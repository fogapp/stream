# typed: strict
# frozen_string_literal: true

module Creators
  # When YouTube is searched for creators (PROPOSAL §5.6): by itself only
  # while Settings › YouTube says so, and otherwise when somebody asks. What
  # does the looking is Rounds, which goes on with one until it's finished.
  module Scan
    extend T::Sig

    sig { returns(T::Boolean) }
    def self.automatic? = AppSetting.current.scan_creators

    # How many of these creators will be scanned that weren't going to be.
    sig { params(creators: T.untyped).returns(Integer) }
    def self.ask(creators)
      count = creators.where(scan_asked_at: nil).update_all(scan_asked_at: Time.current) # rubocop:disable Rails/SkipsModelValidations
      WatchCreatorsJob.perform_later if count.positive?
      count
    end

    # For Settings and the Creators page.
    sig { returns(T::Hash[Symbol, T.untyped]) }
    def self.status
      creators = Creator.all
      {
        automatic: automatic?, count: creators.count, scanning: creators.where.not(scan_asked_at: nil).count,
        last_scanned_at: creators.maximum(:discovered_at), held_until: Pace.youtube.held_until
      }
    end
  end
end
