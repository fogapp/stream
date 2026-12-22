# typed: strict
# frozen_string_literal: true

module Think
  # The household's own models, run by think (PROPOSAL §5.6), at its
  # OpenAI-compatible address. Never a model outside the house: without
  # think, or with its machines away, what would be asked waits.
  class Models
    extend T::Sig
    include UpstreamHttpClient

    class Error < UpstreamHttpClient::Error; end
    # Its machine is away, starting or full: ask again later.
    class Busy < Error; end

    # The one think keeps for decisions: it answers with how likely each
    # answer is, and writes nothing.
    DECIDER = "ggml-org/Clef-Flash-GGUF:BF16"

    # Yes or no, or one of `choices` (an answer => what it means).
    class Question < T::Struct
      extend T::Sig

      const :instructions, String
      const :choices, T.nilable(T::Hash[String, String]), default: nil

      sig { returns(T::Hash[Symbol, T.untyped]) }
      def as_body = { type: choices ? "choice" : "noul", instructions: instructions, criteria: choices }.compact
    end

    sig { returns(T::Boolean) }
    def self.configured? = Client.configured?

    sig { override.returns(String) }
    def service_name = "think"

    sig { override.returns(T.class_of(UpstreamHttpClient::Error)) }
    def error_class = Error

    # think's server is a sibling app on the fog network, at the address fog injected.
    sig { override.returns(T::Boolean) }
    def allow_private_addresses? = true # rubocop:disable Stream/NoUnreviewedPrivateEgress

    # A model that has to be loaded first takes most of a minute.
    sig { override.returns(Integer) }
    def read_timeout = 90

    # How likely each answer is, by question: "yes" for a yes-or-no, each
    # choice for the rest. An answer that isn't a likelihood is left out.
    sig { params(state: String, questions: T::Hash[String, Question]).returns(T::Hash[String, T::Hash[String, Float]]) }
    def decide(state, questions)
      body = { model: DECIDER, state: state, questions: questions.transform_values(&:as_body) }
      said = parse_object(http_post_json("#{ENV.fetch('THINK_URL').chomp('/')}/v1/systemone", body: body,
        headers: { "Authorization" => "Bearer #{ENV.fetch('THINK_API_KEY')}" }), strict: true)["answers"]
      raise Error, "think answered something that isn't a decision" unless said.is_a?(Hash)

      questions.each_with_object({}) do |(id, question), out|
        answer = said[id]
        next unless answer.is_a?(Hash)

        likely = question.choices ? answer["probabilities"].then { |all| all.is_a?(Hash) ? all.select { |key, _| question.choices&.key?(key) } : {} } : { "yes" => answer["noul"] }
        out[id] = likely.transform_values(&:to_f) if likely.any? && likely.values.all? { |value| value.is_a?(Numeric) && value.between?(0, 1) }
      end
    end

    private

    # think says 503 when no machine can answer now.
    sig do
      params(response: ::Net::HTTPResponse, url: String, redirects_left: Integer, headers: T::Hash[String, String], max_bytes: Integer,
        body: T.nilable(String), error_body: T.nilable(String)).returns(UpstreamHttpClient::Response)
    end
    def handle_response(response, url:, redirects_left:, headers:, max_bytes:, body: nil, error_body: nil)
      raise Busy.new("think has no machine free to answer", status: 503) if response.is_a?(::Net::HTTPServiceUnavailable)

      super
    end
  end
end
