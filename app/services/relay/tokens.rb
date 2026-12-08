# typed: strict
# frozen_string_literal: true

module Relay
  # A login for one of Stream's own pages (a TV's browser) to connect to
  # Relay as a client of Stream's, narrower than Stream: signed here with
  # RELAY_TOKEN_KEY, checked by Relay, never sent to Relay to make
  # (relay:internal/auth/token.go):
  #
  #   rt1.<base64url claims>.<base64url HMAC-SHA256(key, "rt1.<claims>")>
  #
  # It is the MQTT password, with Stream's login as the username. Relay
  # checks it when the page connects; a page reconnecting asks for a new
  # one.
  module Tokens
    extend T::Sig

    PREFIX = "rt1."
    LIFETIME = T.let(1.hour, ActiveSupport::Duration)

    # rules: [{ pattern:, access: "read" | "write" | "readwrite" }], each
    # under apps/<Stream's login>/ ("%u" stands for it).
    sig do
      params(sub: String, rules: T::Array[T::Hash[Symbol, String]], client_id: T.nilable(String),
        lifetime: ActiveSupport::Duration).returns(String)
    end
    def self.issue(sub:, rules:, client_id: nil, lifetime: LIFETIME)
      claims = { sub: sub, exp: lifetime.from_now.to_i, cid: client_id, rules: rules }.compact
      body = PREFIX + Base64.urlsafe_encode64(claims.to_json, padding: false)
      signature = OpenSSL::HMAC.digest("SHA256", ENV.fetch("RELAY_TOKEN_KEY"), body)
      "#{body}.#{Base64.urlsafe_encode64(signature, padding: false)}"
    end
  end
end
