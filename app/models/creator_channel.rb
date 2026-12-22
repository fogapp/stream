# typed: strict
# frozen_string_literal: true

# A YouTube channel a creator was found on (PROPOSAL §5.6), whoever runs
# it. Not a Channel, which is a folder of videos in the library: this is
# somewhere to look. One that turned out to have nothing of theirs is kept
# as unrelated, so it isn't asked about again every day.
class CreatorChannel < ApplicationRecord
  extend T::Sig
  include HouseholdScoped

  # What happens to a new video of theirs there.
  class Rule < T::Enum
    include ApplicationEnum
    enums do
      # Fetched when the evidence is sure. Their own channels, and any
      # someone includes.
      Get = new("get")
      # Shown on the creator's page, for a person to pick.
      Ask = new("ask")
      # Neither, and no longer looked at.
      Ignore = new("ignore")
    end
  end

  belongs_to :creator
  has_many :videos, class_name: "CreatorVideo", dependent: :delete_all, inverse_of: :creator_channel

  attribute :role, Creators::Role
  attribute :rule, Rule

  validates :title, presence: true

  scope :worth_showing, -> { where.not(role: Creators::Role::Unrelated.serialize) }

  sig { returns(Creators::Evidence::Profile) }
  def profile = Creators::Evidence::Profile.new(uploads: uploads, linked: linked, named: named, hosted: hosted)

  # One about them, checked every hour for something new.
  sig { returns(T::Boolean) }
  def watched?
    return false if rule_enum == Rule::Ignore

    rule_enum == Rule::Get || role_enum == Creators::Role::Official || profile.dedicated?
  end
end
