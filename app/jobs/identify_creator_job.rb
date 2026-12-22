# typed: strict
# frozen_string_literal: true

# Finds out who a creator is (PROPOSAL §5.6): when one is added, when
# somebody asks again, and once a month. A site that has to be left alone
# for now is asked for the rest later, by this job again.
class IdentifyCreatorJob < ApplicationJob
  extend T::Sig

  queue_as :sync
  limits_concurrency to: 1, key: ->(creator_id) { "creator_identity:#{creator_id}" }, duration: 15.minutes

  sig { params(creator_id: String).void }
  def perform(creator_id)
    creator = Creator.unscoped.find_by(id: creator_id)
    return if creator.nil?

    later = Pace.in_background { Creators::Identifier.new(creator).call }
    self.class.set(wait_until: later + 5.seconds).perform_later(creator.id) if later
    # What was found is judged again by whatever's been learned.
    Creators::Judge.new(creator.reload).call if creator.discovered_at
    # Found out about just now, so due a first scan.
    WatchCreatorsJob.perform_later if creator.discovered_at.nil? && Creators::Scan.automatic?
  end
end
