# typed: strict
# frozen_string_literal: true

module Creators
  # What a channel or a video is to a creator (PROPOSAL §5.6).
  class Role < T::Enum
    extend T::Sig
    include ApplicationEnum

    enums do
      # Their own channel.
      Official = new("official")
      # Cut from what they made: highlights, edits, compilations.
      Clips = new("clips")
      # A whole stream, or something as long as one.
      FullStream = new("full_stream")
      # They're in it, on somebody else's channel.
      Guest = new("guest")
      # Somebody talking about them.
      About = new("about")
      Unrelated = new("unrelated")
    end

    # Whether the creator is in the picture, rather than its subject.
    sig { returns(T::Boolean) }
    def features?
      case self
      when Official, Clips, FullStream, Guest then true
      when About, Unrelated then false
      else T.absurd(self)
      end
    end
  end
end
