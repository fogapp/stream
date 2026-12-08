# typed: false
# frozen_string_literal: true

require "rails_helper"

# The logins Stream signs for its screens, in the format Relay checks
# (relay:internal/auth/token.go).
RSpec.describe Relay::Tokens do
  before { stub_const("ENV", ENV.to_h.merge("RELAY_TOKEN_KEY" => "k3y")) }

  it "signs its claims with the token key" do
    token = described_class.issue(sub: "screen-1", client_id: "c1", rules: [ { pattern: "apps/%u/screens/1/bell", access: "read" } ])
    expect(token).to start_with("rt1.")
    body, signature = token.rpartition(".").values_at(0, 2)
    expect(Base64.urlsafe_decode64(signature)).to eq(OpenSSL::HMAC.digest("SHA256", "k3y", body))
    claims = JSON.parse(Base64.urlsafe_decode64(body.delete_prefix("rt1.")))
    expect(claims).to include("sub" => "screen-1", "cid" => "c1", "rules" => [ { "pattern" => "apps/%u/screens/1/bell", "access" => "read" } ])
    expect(claims["exp"]).to be_within(5).of(1.hour.from_now.to_i)
  end
end
