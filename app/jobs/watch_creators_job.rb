# typed: strict
# frozen_string_literal: true

# Every hour (PROPOSAL §5.6): each creator's known channels are checked,
# and one not searched for since yesterday is searched for instead. Only
# while creators are scanned automatically (Settings › YouTube).
class WatchCreatorsJob < ApplicationJob
  extend T::Sig

  queue_as :default

  # A little under a day, so it's the same hour each time.
  SEARCH_EVERY = T.let(23.hours, ActiveSupport::Duration)

  sig { void }
  def perform
    return unless Creators::Scan.automatic?

    looked_up = Creator.unscoped.where.not(identified_at: nil)
    due = looked_up.where(discovered_at: [ nil, (...SEARCH_EVERY.ago) ]).pluck(:id)
    jobs = due.map { |id| DiscoverCreatorJob.new(id) } + looked_up.where.not(id: due).pluck(:id).map { |id| CheckCreatorJob.new(id) }
    ActiveJob.perform_all_later(jobs) if jobs.any?
  end
end
