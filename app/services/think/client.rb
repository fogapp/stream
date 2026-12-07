# typed: strict
# frozen_string_literal: true

module Think
  # think, the household's own machines (think:docs/transcoding.md).
  # Nothing is pasted: connecting think on Stream's Integrations tab in fog
  # sets THINK_URL and THINK_API_KEY, a key minted for Stream alone. Stream
  # hands it video conversions, which think runs on whichever machine has
  # room; the machine reads the original from Stream and uploads what it
  # makes, by the run token in each URL (ThinkTranscodeRunsController).
  class Client
    extend T::Sig
    include UpstreamHttpClient

    class Error < UpstreamHttpClient::Error; end

    sig { returns(T::Boolean) }
    def self.configured? = ENV["THINK_URL"].present? && ENV["THINK_API_KEY"].present?

    sig { override.returns(String) }
    def service_name = "think"

    sig { override.returns(T.class_of(UpstreamHttpClient::Error)) }
    def error_class = Error

    # think's server is a sibling app on the fog network, at the address fog injected.
    sig { override.returns(T::Boolean) }
    def allow_private_addresses? = true # rubocop:disable Stream/NoUnreviewedPrivateEgress

    # A poll answers at once; one that doesn't is a server in trouble, and
    # the next poll is a quarter of a second away.
    sig { override.returns(Integer) }
    def read_timeout = 5

    # One poll: the runs to start and to stop, and every run Stream still
    # counts live. Answered with the pools there are and what became of
    # Stream's runs.
    sig do
      params(start: T::Array[T::Hash[Symbol, T.untyped]], stop: T::Array[String], live: T::Array[String]).returns(T::Hash[String, T.untyped])
    end
    def transcode(start:, stop:, live:)
      response = http_post_json("#{ENV.fetch('THINK_URL').chomp('/')}/think/v1/transcode",
        body: { start: start, stop: stop, live: live }, headers: { "Authorization" => "Bearer #{ENV.fetch('THINK_API_KEY')}" })
      parse_object(response, strict: true)
    end
  end
end
