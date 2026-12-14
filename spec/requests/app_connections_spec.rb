# typed: false
# frozen_string_literal: true

require "rails_helper"

# fog:docs/integrations-contract.md, "From an app's own pages": Settings ›
# Integrations offers to connect Stream to the apps fog names, with fog
# stubbed at its address.
RSpec.describe "Apps fog can connect Stream to", type: :request do
  let(:household) { create_household }
  let(:admin) { create_user(household: household, role: "admin") }
  let(:member) { create_user(household: household) }
  let(:fog) { "http://fog.test:8080" }
  let(:issuer) { "https://fog.home.test" }
  let(:link) { "https://fog.home.test/apps/stream/integrations?connect=hook" }

  before do
    stub_const("ENV", ENV.to_h.merge("FOG_API_TOKEN" => "fog-secret", "FOG_API_URL" => fog, "OIDC_ISSUER" => issuer,
      "OIDC_CLIENT_ID" => "stream", "OIDC_CLIENT_SECRET" => "s3cret"))
  end

  def fog_answers(person:, integrations:)
    stub_request(:get, "#{fog}/app/v1/integrations").with(query: { person: person }, headers: { "Authorization" => "Bearer fog-secret" })
      .to_return(status: 200, headers: { "Content-Type" => "application/json" }, body: { integrations: integrations }.to_json)
  end

  it "lists them for the admin, asking fog as the person fog knows them to be" do
    admin.identities.create!(issuer: issuer, subject: "person:01J/01K")
    admin.identities.create!(issuer: "https://elsewhere.test", subject: "someone-else")
    asked = fog_answers(person: "person:01J/01K", integrations: [
      { app: "hook", role: "provider", installed: true, state: "available", connectUrl: link },
      { app: "hook", role: "consumer", installed: true, state: "connected" },
      { app: "glass", role: "provider", installed: false, state: "available", problem: "Install glass, then connect it" }
    ])

    get "/api/v1/app_connections", headers: auth_headers(admin)

    expect(response).to have_http_status(:ok)
    expect(asked).to have_been_requested
    expect(json).to eq([
      { "app" => "hook", "role" => "provider", "installed" => true, "state" => "available", "incomplete" => false,
        "consent" => false, "restarts" => false, "problem" => nil, "connect_url" => link },
      { "app" => "hook", "role" => "consumer", "installed" => true, "state" => "connected", "incomplete" => false,
        "consent" => false, "restarts" => false, "problem" => nil, "connect_url" => nil },
      { "app" => "glass", "role" => "provider", "installed" => false, "state" => "available", "incomplete" => false,
        "consent" => false, "restarts" => false, "problem" => "Install glass, then connect it", "connect_url" => nil }
    ])
  end

  it "asks as nobody for an admin fog didn't sign in, so fog offers no link" do
    asked = fog_answers(person: "", integrations: [ { app: "hook", role: "provider", installed: true, state: "available" } ])

    get "/api/v1/app_connections", headers: auth_headers(admin)

    expect(asked).to have_been_requested
    expect(json.first["connect_url"]).to be_nil
  end

  it "is an admin's" do
    get "/api/v1/app_connections", headers: auth_headers(member)
    expect(response).to have_http_status(:forbidden)
  end

  it "is empty outside fog, and when fog can't say" do
    stub_request(:get, "#{fog}/app/v1/integrations").with(query: { person: "" }).to_return(status: 404)
    get "/api/v1/app_connections", headers: auth_headers(admin)
    expect(json).to eq([])

    stub_const("ENV", ENV.to_h.except("FOG_API_URL"))
    get "/api/v1/app_connections", headers: auth_headers(admin)
    expect(json).to eq([])
  end
end
