# typed: strict
# frozen_string_literal: true

# What someone said about a video found for a creator (PROPOSAL §5.6).
# "That's not them" and "not my kind of thing" are different lessons, so
# the reason says which question it answers. It keeps what the video looked
# like, and what to put back if they change their mind.
class CreatorVerdict < ApplicationRecord
  extend T::Sig
  include HouseholdScoped

  class Reason < T::Enum
    include ApplicationEnum
    enums do
      Good = new("good")
      NotThem = new("not_them")
      OnlyMentioned = new("only_mentioned")
      PoorEdit = new("poor_edit")
      NotMyThing = new("not_my_thing")
      Duplicate = new("duplicate")
      NeverThisChannel = new("never_this_channel")
    end

    extend T::Sig

    # Is it them? Nil when it doesn't say.
    sig { returns(T.nilable(T::Boolean)) }
    def match
      case self
      when Good, PoorEdit, NotMyThing, Duplicate then true
      when NotThem, OnlyMentioned then false
      when NeverThisChannel then nil
      else T.absurd(self)
      end
    end

    # Is it wanted, being them?
    sig { returns(T.nilable(T::Boolean)) }
    def taste
      case self
      when Good then true
      when PoorEdit, NotMyThing, NeverThisChannel then false
      when NotThem, OnlyMentioned, Duplicate then nil
      else T.absurd(self)
      end
    end
  end

  belongs_to :creator
  belongs_to :user, optional: true

  attribute :reason, Reason

  sig { returns(T::Boolean) }
  def bad? = reason_enum != Reason::Good
end
