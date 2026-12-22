# typed: strict
# frozen_string_literal: true

# A profile following a creator's videos (PROPOSAL §5.6), whichever channels
# they arrive on: what's downloaded is the household's, who's told is this.
class CreatorFollow < ApplicationRecord
  extend T::Sig

  belongs_to :profile
  belongs_to :creator
end
