# typed: strict
# frozen_string_literal: true

module Relay
  # Relay, the household's MQTT broker. Nothing is pasted: connecting
  # Relay's MQTT offer on Stream's Integrations tab in fog sets RELAY_URL,
  # RELAY_PUBLIC_URL, and a login of Stream's own (RELAY_USERNAME,
  # RELAY_PASSWORD) with a key to sign its screens' logins
  # (RELAY_TOKEN_KEY). Stream may publish and subscribe under
  # apps/<RELAY_USERNAME>/. Its server publishes over HTTP, the one way a
  # fog app reaches another; its pages connect over MQTT-over-WebSockets.
  class Client
    extend T::Sig
    include UpstreamHttpClient

    class Error < UpstreamHttpClient::Error; end

    sig { returns(T::Boolean) }
    def self.configured?
      %w[RELAY_URL RELAY_USERNAME RELAY_PASSWORD RELAY_TOKEN_KEY].all? { |name| ENV[name].present? }
    end

    # Topics are Stream's under apps/<its login>/.
    sig { params(path: String).returns(String) }
    def self.topic(path) = "apps/#{ENV.fetch('RELAY_USERNAME')}/#{path}"

    sig { override.returns(String) }
    def service_name = "Relay"

    sig { override.returns(T.class_of(UpstreamHttpClient::Error)) }
    def error_class = Error

    # Relay is a sibling app on the fog network, at the address fog injected.
    sig { override.returns(T::Boolean) }
    def allow_private_addresses? = true # rubocop:disable Stream/NoUnreviewedPrivateEgress

    # A doorbell nobody hears in two seconds is late enough that the
    # screen's own poll will find the command first.
    sig { override.returns(Integer) }
    def open_timeout = 2

    sig { override.returns(Integer) }
    def read_timeout = 2

    sig { params(path: String, payload: String, qos: Integer, retain: T::Boolean).void }
    def publish(path, payload, qos: 1, retain: false)
      http_post_json("#{ENV.fetch('RELAY_URL').chomp('/')}/api/v1/publish",
        body: { topic: self.class.topic(path), payload: payload, qos: qos, retain: retain },
        headers: { "Authorization" => "Basic #{Base64.strict_encode64("#{ENV.fetch('RELAY_USERNAME')}:#{ENV.fetch('RELAY_PASSWORD')}")}" })
    end
  end
end
