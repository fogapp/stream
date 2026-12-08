# typed: strict
# frozen_string_literal: true

module Remote
  # A screen that can be played to hears about a command the moment it's
  # sent, through Relay (the household's MQTT broker), instead of on its
  # next poll. The bell carries no command: the screen asks for its
  # commands as it always does, so a command is still handed over once,
  # from Postgres, and nothing about it (a profile token) passes through
  # the broker. With Relay not connected, or down, the screen's poll
  # finds the command as before.
  module Doorbell
    extend T::Sig

    # Where a screen listens, and where it says it's there: the topics its
    # login may use, and nothing else of Stream's.
    sig { params(device: Device).returns(String) }
    def self.bell_path(device) = "screens/#{device.id}/bell"

    sig { params(device: Device).returns(String) }
    def self.presence_path(device) = "screens/#{device.id}/online"

    sig { params(device: Device, command: DeviceCommand).void }
    def self.ring(device, command)
      return unless Relay::Client.configured?

      Relay::Client.new.publish(bell_path(device), command.id.to_s)
    rescue UpstreamHttpClient::Error => e
      Rails.logger.warn("remote: Relay didn't take the doorbell for #{device.id}: #{e.message}")
    end

    # How a screen connects to Relay: nil when Relay isn't connected to
    # Stream (on fog, or from where the screen is).
    sig { params(device: Device).returns(T.nilable(Connection)) }
    def self.connection(device)
      return nil unless Relay::Client.configured?

      public_url = ENV["RELAY_PUBLIC_URL"].to_s
      return nil if public_url.blank?

      client_id = "stream-screen-#{device.id}"
      token = Relay::Tokens.issue(sub: "screen-#{device.id}", client_id: client_id, rules: [
        { pattern: "apps/%u/#{bell_path(device)}", access: "read" },
        { pattern: "apps/%u/#{presence_path(device)}", access: "write" }
      ])
      Connection.new(url: "#{public_url.sub(/\Ahttp/, 'ws').chomp('/')}/mqtt", username: ENV.fetch("RELAY_USERNAME"),
        password: token, client_id: client_id, bell_topic: Relay::Client.topic(bell_path(device)),
        presence_topic: Relay::Client.topic(presence_path(device)), expires_at: Relay::Tokens::LIFETIME.from_now)
    end

    class Connection < T::Struct
      const :url, String
      const :username, String
      const :password, String
      const :client_id, String
      const :bell_topic, String
      const :presence_topic, String
      const :expires_at, ActiveSupport::TimeWithZone
    end
  end
end
