# typed: strict
# frozen_string_literal: true

# One creator's trained weights (PROPOSAL §5.6), and how well they did on
# verdicts they hadn't seen. Every version is kept; one of each kind is
# current, or none.
class CreatorModel < ApplicationRecord
  extend T::Sig
  include HouseholdScoped

  class Kind < T::Enum
    include ApplicationEnum
    enums do
      # Is it them?
      Match = new("match")
      # Is it the household's kind of thing?
      Taste = new("taste")
    end
  end

  belongs_to :creator

  attribute :kind, Kind

  scope :in_use, -> { where(current: true) }

  sig { params(features: T::Hash[String, Float]).returns(Float) }
  def chance(features) = Creators::Learner.new(weights.transform_values(&:to_f)).chance(features)
end
