# typed: strict
# frozen_string_literal: true

# Looks at the feeds of a creator's known channels for anything new
# (PROPOSAL §5.6).
class CheckCreatorJob < ApplicationJob
  extend T::Sig

  queue_as :sync
  limits_concurrency to: 1, key: ->(creator_id) { "creator_check:#{creator_id}" }, duration: 30.minutes

  sig { params(creator_id: String).void }
  def perform(creator_id)
    creator = Creator.unscoped.find_by(id: creator_id)
    # Turned off since this was queued.
    return if creator.nil? || !Creators::Scan.automatic?

    Creators::Discovery.new(creator).check
    FetchForCreatorJob.perform_later(creator.id)
  end
end
