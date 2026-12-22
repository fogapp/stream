# typed: strict
# frozen_string_literal: true

# What a creator sounds like (PROPOSAL §5.6): the middle of many short
# voiceprints of their own videos. Made and compared in the house.
class CreatorVoice < ApplicationRecord
  extend T::Sig
  include HouseholdScoped

  belongs_to :creator

  sig { returns(T::Boolean) }
  def known? = print.any?
end
