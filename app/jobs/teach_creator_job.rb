# typed: strict
# frozen_string_literal: true

# Learns from what someone just said about a creator's videos (PROPOSAL
# §5.6), and weighs everything found again with it.
class TeachCreatorJob < ApplicationJob
  extend T::Sig

  queue_as :sync
  limits_concurrency to: 1, key: ->(creator_id) { "creator_teach:#{creator_id}" }, duration: 15.minutes

  sig { params(creator_id: String).void }
  def perform(creator_id)
    creator = Creator.unscoped.find_by(id: creator_id)
    return if creator.nil?

    changed = Creators::Teacher.new(creator).call
    Creators::Judge.new(creator).call
    return unless changed

    Activity.record(source: "creators", event: "creator.learned", subject: creator, household_id: creator.household_id,
      summary: "Learned from what was said about #{creator.name}'s videos: #{creator.videos.where.not(hidden_by: nil).count} are set aside")
  end
end
