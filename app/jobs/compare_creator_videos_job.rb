# typed: strict
# frozen_string_literal: true

# Holds what's new of a creator's in the library against other channels'
# cuts from the same days (PROPOSAL §5.6). A whole-file read each, once:
# the fingerprint is kept.
class CompareCreatorVideosJob < ApplicationJob
  extend T::Sig

  queue_as :heavy
  limits_concurrency to: 1, key: ->(creator_id) { "creator_sound:#{creator_id}" }, duration: 6.hours
  retry_on ToolRunner::Timeout, wait: 1.hour, attempts: 2
  # Nothing to fingerprint with: titles are all there is to go by.
  discard_on Markers::Fingerprinter::Unavailable

  # Downloads come a few at a time; one look does for all of them.
  WAIT = T.let(10.minutes, ActiveSupport::Duration)

  sig { params(creator_id: String).void }
  def self.soon(creator_id)
    return unless Rails.cache.write("stream/creators/sound/#{creator_id}", true, unless_exist: true, expires_in: WAIT)

    set(wait: WAIT).perform_later(creator_id)
  end

  sig { params(creator_id: String).void }
  def perform(creator_id)
    creator = Creator.unscoped.find_by(id: creator_id)
    return if creator.nil?

    sound = Creators::Sound.new(creator, hold: HoldHeavyWhileWatchingJob.hold)
    sound.call
    self.class.soon(creator.id) if sound.unfinished?
  end

  sig { override.params(error: Exception).returns(T::Boolean) }
  def report_death?(error) = !error.is_a?(Markers::Fingerprinter::Unavailable)
end
