# typed: strict
# frozen_string_literal: true

module Fog
  # The app-facing fog surface Stream reads (fog:docs/files-contract.md):
  # where its own folders come from (GET /app/v1/files/mounts), the apps
  # it uses with the path translations to them (GET /app/v1/connections),
  # and the apps it can be connected to, with where an operator does that
  # (GET /app/v1/integrations, fog:docs/integrations-contract.md).
  # Fog injects FOG_API_URL and FOG_API_TOKEN; without them — Stream outside
  # fog — every answer is nil and nothing changes.
  class Api
    extend T::Sig
    include UpstreamHttpClient

    class Error < UpstreamHttpClient::Error; end

    class Mount < T::Struct
      const :mount, String
      const :host_path, String
      const :read_only, T::Boolean
    end

    # One app on the other end of a want with Stream. `role` is the other
    # app's part: "provider" when Stream wants it, "consumer" when it wants
    # Stream. `connect_url` is the page in fog that connects the two, there
    # only when the person asked about could use it.
    class Integration < T::Struct
      const :app, String
      const :role, String
      const :installed, T::Boolean
      const :state, String
      const :incomplete, T::Boolean
      const :consent, T::Boolean
      const :restarts, T::Boolean
      const :problem, T.nilable(String)
      const :connect_url, T.nilable(String)
    end

    sig { returns(T::Boolean) }
    def self.available? = ENV["FOG_API_URL"].present? && ENV["FOG_API_TOKEN"].present?

    sig { override.returns(String) }
    def service_name = "Fog"

    sig { override.returns(T.class_of(UpstreamHttpClient::Error)) }
    def error_class = Error

    # Fog runs on this machine and hands the app its own address.
    sig { override.returns(T::Boolean) }
    def allow_private_addresses? = true # rubocop:disable Stream/NoUnreviewedPrivateEgress

    sig { override.returns(Integer) }
    def read_timeout = 5

    # Stream's Files-backed folders; nil when fog can't be asked.
    sig { returns(T.nilable(T::Array[Mount])) }
    def mounts
      body = get_json("/app/v1/files/mounts")
      return nil unless body.is_a?(Hash)

      Array(body["mounts"]).grep(Hash).map do |m|
        Mount.new(mount: m["mount"].to_s, host_path: m["hostPath"].to_s, read_only: m["readOnly"] == true)
      end
    end

    # Every { "remote", "local" } path row fog hands over, across the apps
    # Stream uses; nil when fog can't be asked.
    sig { returns(T.nilable(T::Array[T::Hash[String, String]])) }
    def path_rows
      body = get_json("/app/v1/connections")
      return nil unless body.is_a?(Hash)

      Array(body["connections"]).grep(Hash).flat_map do |c|
        Array(c["paths"]).grep(Hash).map { |r| { "remote" => r["remote"].to_s, "local" => r["local"].to_s } }
      end
    end

    # The apps on the other end of a want with Stream, for the person at
    # this fog address ("" for someone fog doesn't know, who is offered no
    # link); nil when fog can't be asked, or is too old to answer.
    sig { params(person: String).returns(T.nilable(T::Array[Integration])) }
    def integrations(person:)
      body = get_json("/app/v1/integrations?#{{ person: person }.to_query}")
      return nil unless body.is_a?(Hash)

      Array(body["integrations"]).grep(Hash).map do |i|
        Integration.new(app: i["app"].to_s, role: i["role"].to_s, installed: i["installed"] == true,
          state: i["state"].to_s, incomplete: i["incomplete"] == true, consent: i["consent"] == true,
          restarts: i["restarts"] == true, problem: i["problem"].presence, connect_url: i["connectUrl"].presence)
      end
    end

    private

    sig { params(path: String).returns(T.untyped) }
    def get_json(path)
      return nil unless self.class.available?

      response = http_get("#{ENV.fetch('FOG_API_URL').chomp('/')}#{path}",
        headers: { "Authorization" => "Bearer #{ENV.fetch('FOG_API_TOKEN')}", "Accept" => "application/json" })
      JSON.parse(response.body.to_s)
    rescue UpstreamHttpClient::Error, JSON::ParserError
      nil
    end
  end
end
