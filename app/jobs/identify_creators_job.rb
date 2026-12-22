# typed: strict
# frozen_string_literal: true

# Fans out to every creator whose page is due another look, or whose last
# one had a source that didn't answer (PROPOSAL §5.6). YouTube is one of
# those sources, so only while creators are scanned automatically.
class IdentifyCreatorsJob < ApplicationJob
  extend T::Sig

  queue_as :default

  EVERY = T.let(30.days, ActiveSupport::Duration)

  sig { void }
  def perform
    return unless Creators::Scan.automatic?

    ids = Creator.unscoped.where(identified_at: [ nil, (...EVERY.ago) ]).or(Creator.unscoped.where.not(identify_error: nil)).pluck(:id)
    ActiveJob.perform_all_later(ids.map { |id| IdentifyCreatorJob.new(id) }) if ids.any?
  end
end
