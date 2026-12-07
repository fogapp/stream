# typed: strict
# frozen_string_literal: true

module Playback
  # What a fallback rules out: the rungs
  # of the ladder a play has already failed on, so the decision picks the
  # next one down. Kept on the session's decision, so a second fallback
  # builds on the first. Also how much a conversion was let off when this
  # machine couldn't make it as fast as it plays (EncodeSpeed): a faster
  # preset, then a smaller picture.
  class Constraints < T::Struct
    extend T::Sig

    # The original file, as the browser opens it.
    const :no_direct, T::Boolean, default: false
    # The file's optimized version.
    const :no_optimized, T::Boolean, default: false
    # The sound converted to stereo AAC, however well it might copy.
    const :convert_audio, T::Boolean, default: false
    # The picture converted to H.264, however well it might copy.
    const :convert_video, T::Boolean, default: false
    # Converted on this machine's CPU: a hardware encoder (or the node that
    # has one) failed.
    const :software, T::Boolean, default: false
    # Converted with a faster preset: this CPU fell behind the player.
    const :faster, T::Boolean, default: false
    # Converted no taller than this: this machine fell behind at the height
    # it was converting to, even so.
    const :max_height, T.nilable(Integer), default: nil

    NONE = T.let(new, Constraints)

    sig { params(raw: T.untyped).returns(Constraints) }
    def self.from_h(raw)
      return NONE unless raw.is_a?(Hash)

      flags = props.keys.excluding(:max_height).to_h { |name| [ name, raw[name.to_s] == true ] }
      height = raw["max_height"]
      new(**flags, max_height: height.is_a?(Integer) && height.positive? ? height : nil)
    end

    sig { returns(T::Hash[String, T.any(T::Boolean, Integer)]) }
    def to_h = serialize.select { |_, value| value == true || value.is_a?(Integer) }

    sig { returns(T::Boolean) }
    def none? = to_h.empty?

    sig { params(changes: T.nilable(T.any(T::Boolean, Integer))).returns(Constraints) }
    def with(**changes) = Constraints.new(**serialize.symbolize_keys, **changes)

    # Both sets of rungs ruled out, and the shorter of two height limits.
    sig { params(other: Constraints).returns(Constraints) }
    def |(other)
      flags = serialize.symbolize_keys.except(:max_height).to_h { |name, value| [ name, value == true || other.serialize[name.to_s] == true ] }
      Constraints.new(**flags, max_height: [ max_height, other.max_height ].compact.min)
    end
  end
end
