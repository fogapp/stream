# typed: strict
# frozen_string_literal: true

# Searches YouTube for one creator (PROPOSAL §5.6). One at a time for the
# whole server: searches are what YouTube slows down for. `by_hand` is one
# somebody asked for (Creators::Scan), which runs whatever the setting says.
class DiscoverCreatorJob < ApplicationJob
  extend T::Sig

  queue_as :sync
  limits_concurrency to: 1, key: ->(_creator_id, **) { "creator_discovery" }, duration: 1.hour

  sig { params(creator_id: String, by_hand: T::Boolean).void }
  def perform(creator_id, by_hand: false)
    creator = Creator.unscoped.find_by(id: creator_id)
    return if creator.nil?
    # Turned off since this was queued, or somebody's own is on its way.
    return if !by_hand && (!Creators::Scan.automatic? || Creators::Scan.waiting?(creator))

    scan(creator)
  ensure
    creator&.update_columns(scan_asked_at: nil) if by_hand # rubocop:disable Rails/SkipsModelValidations
  end

  private

  sig { params(creator: Creator).void }
  def scan(creator)
    first = creator.discovered_at.nil?
    started = Time.current
    Creators::Discovery.new(creator).call
    tell_of(creator, started) unless first
    FetchForCreatorJob.perform_later(creator.id)
    # What was in the library before it was known to be theirs.
    CompareCreatorVideosJob.soon(creator.id)
    ListenForCreatorJob.perform_later(creator.id) if Think::Models.configured?
  end

  # A channel of theirs that's turned up since: whether to include it is an
  # admin's to say. Not one they were only a guest on.
  sig { params(creator: Creator, since: ActiveSupport::TimeWithZone).void }
  def tell_of(creator, since)
    channels = CreatorChannel.unscoped.where(creator_id: creator.id, created_at: since.., rule: CreatorChannel::Rule::Ask.serialize,
      role: [ Creators::Role::Official, Creators::Role::Clips, Creators::Role::FullStream ].map(&:serialize)).order(score: :desc).to_a
    return if channels.empty?

    named = channels.first(2).map(&:title)
    named << "#{channels.size - 2} more" if channels.size > 2
    Notifier.notify(users: User.where(household_id: creator.household_id).select(&:admin?), kind: "creator_channels",
      title: "#{channels.one? ? "A new channel" : "New channels"} for #{creator.name}: #{named.to_sentence}",
      path: "/creator/#{creator.id}?tab=channels", dedupe_key: "creator_channel:#{T.must(channels.first).id}")
  end
end
