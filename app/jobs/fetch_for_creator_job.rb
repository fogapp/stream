# typed: strict
# frozen_string_literal: true

# Queues the downloads a creator has coming (PROPOSAL §5.6), as far as
# their disk budget goes. DownloadVideoJob does the fetching.
class FetchForCreatorJob < ApplicationJob
  extend T::Sig

  queue_as :sync
  limits_concurrency to: 1, key: ->(creator_id) { "creator_fetch:#{creator_id}" }, duration: 15.minutes

  sig { params(creator_id: String).void }
  def perform(creator_id)
    creator = Creator.unscoped.find_by(id: creator_id)
    Creators::Acquirer.new(creator).call if creator
  end
end
