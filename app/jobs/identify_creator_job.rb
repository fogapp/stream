# typed: strict
# frozen_string_literal: true

# Finds out who a creator is (PROPOSAL §5.6): when one is added, when
# somebody asks again, and once a month.
class IdentifyCreatorJob < ApplicationJob
  extend T::Sig

  queue_as :sync
  limits_concurrency to: 1, key: ->(creator_id) { "creator_identity:#{creator_id}" }, duration: 15.minutes

  sig { params(creator_id: String).void }
  def perform(creator_id)
    creator = Creator.unscoped.find_by(id: creator_id)
    return if creator.nil?

    Creators::Identifier.new(creator).call
    DiscoverCreatorJob.perform_later(creator.id) if creator.discovered_at.nil? && Creators::Scan.automatic?
  end
end
