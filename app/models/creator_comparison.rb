# typed: strict
# frozen_string_literal: true

# Two of a creator's videos whose sound was held against each other
# (PROPOSAL §5.6), so no two are ever compared twice.
class CreatorComparison < ApplicationRecord
  extend T::Sig
  include HouseholdScoped

  belongs_to :creator

  sig { params(one: String, other: String).returns([ String, String ]) }
  def self.pair(one, other) = one < other ? [ one, other ] : [ other, one ]
end
