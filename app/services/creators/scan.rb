# typed: strict
# frozen_string_literal: true

module Creators
  # When YouTube is searched for creators (PROPOSAL §5.6): by itself only
  # while Settings › YouTube says so, and otherwise when somebody asks. One
  # that's been asked for and hasn't finished isn't asked for again, however
  # often the button is pressed.
  module Scan
    extend T::Sig

    # A scan that never said it finished: the worker went away under it.
    LOST_AFTER = T.let(6.hours, ActiveSupport::Duration)

    sig { returns(T::Boolean) }
    def self.automatic? = AppSetting.current.scan_creators

    # How many of these creators will be scanned that weren't going to be.
    sig { params(creators: T.untyped).returns(Integer) }
    def self.ask(creators)
      creators.pluck(:id).count do |id|
        free = Creator.unscoped.where(id: id, scan_asked_at: [ nil, (...LOST_AFTER.ago) ])
        next false if free.update_all(scan_asked_at: Time.current).zero? # rubocop:disable Rails/SkipsModelValidations

        DiscoverCreatorJob.perform_later(id, by_hand: true)
        true
      end
    end

    sig { params(creator: Creator).returns(T::Boolean) }
    def self.waiting?(creator)
      asked = creator.scan_asked_at
      !asked.nil? && asked > LOST_AFTER.ago
    end

    # For Settings and the Creators page.
    sig { returns(T::Hash[Symbol, T.untyped]) }
    def self.status
      creators = Creator.all
      {
        automatic: automatic?, count: creators.count, scanning: creators.where(scan_asked_at: LOST_AFTER.ago..).count,
        last_scanned_at: creators.maximum(:discovered_at)
      }
    end
  end
end
