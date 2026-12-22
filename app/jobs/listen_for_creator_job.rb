# typed: strict
# frozen_string_literal: true

# Learns a creator's voice, and listens for it in what they might be in
# (PROPOSAL §5.6). One at a time for the whole server: it asks YouTube for
# sound, and think for every few seconds of it.
class ListenForCreatorJob < ApplicationJob
  extend T::Sig

  queue_as :heavy
  limits_concurrency to: 1, key: ->(_creator_id) { "creator_voice" }, duration: 3.hours

  sig { params(creator_id: String).void }
  def perform(creator_id)
    creator = Creator.unscoped.find_by(id: creator_id)
    return if creator.nil?

    Pace.in_background { Creators::Voice.new(creator, listening: Creators::Listening.new(hold: HoldHeavyWhileWatchingJob.hold)).call }
  end
end
