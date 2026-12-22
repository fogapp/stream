# typed: strict
# frozen_string_literal: true

module Think
  # Whose voice a few seconds of speech are (PROPOSAL §5.6), from think's
  # speech engine: numbers to compare with another recording's by cosine,
  # near 0.8 for one voice and near 0.1 for two (think:README.md). The
  # audio goes to a machine in the house, which keeps none of it.
  class Voices
    extend T::Sig
    include UpstreamHttpClient

    class Error < UpstreamHttpClient::Error; end

    # think's name for whichever model listens: the same engine makes both.
    EAR = "transcription"

    class Print < T::Struct
      const :model, String
      # Unit length.
      const :numbers, T::Array[Float]
    end

    sig { override.returns(String) }
    def service_name = "think"

    sig { override.returns(T.class_of(UpstreamHttpClient::Error)) }
    def error_class = Error

    # think's server is a sibling app on the fog network, at the address fog injected.
    sig { override.returns(T::Boolean) }
    def allow_private_addresses? = true # rubocop:disable Stream/NoUnreviewedPrivateEgress

    # The first may wait for the model to load.
    sig { override.returns(Integer) }
    def read_timeout = 90

    # nil for one too short, or too quiet, to tell.
    sig { params(wav: Pathname).returns(T.nilable(Print)) }
    def print(wav)
      said = parse_object(http_post_multipart("#{ENV.fetch('THINK_URL').chomp('/')}/v1/audio/voiceprints", file: wav, filename: "speech.wav",
        content_type: "audio/wav", fields: { "model" => EAR }, headers: { "Authorization" => "Bearer #{ENV.fetch('THINK_API_KEY')}" }), strict: true)
      numbers = said["embedding"]
      raise Error, "think answered something that isn't a voiceprint" unless numbers.is_a?(Array) && numbers.any? && numbers.all?(Numeric)

      size = Math.sqrt(numbers.sum { |number| number.to_f**2 })
      size.zero? ? nil : Print.new(model: said["model"].to_s, numbers: numbers.map { |number| number / size })
    end
  end
end
