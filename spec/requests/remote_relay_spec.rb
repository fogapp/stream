# typed: false
# frozen_string_literal: true

require "rails_helper"

# A screen that can be played to hears about a command at once through
# Relay, when Relay is connected to Stream (Remote::Doorbell); without it,
# the poll is all there is.
RSpec.describe "Remote control through Relay", type: :request do
  let(:household) { create_household }
  let(:user) { create_user(household: household) }
  let(:relay_env) do
    { "RELAY_URL" => "http://relay:8080", "RELAY_PUBLIC_URL" => "https://relay.example.home", "RELAY_USERNAME" => "stream",
      "RELAY_PASSWORD" => "pw", "RELAY_TOKEN_KEY" => "k3y" }
  end

  def as_device(key) = auth_headers(user).merge("X-Stream-Device" => key)

  def screen = Device.create!(household: household, client_key: "tv-1", name: "TV", remote_control: true,
    remote_seen_at: Time.current, last_seen_at: Time.current)

  it "has nothing to offer a screen while Relay isn't connected" do
    screen
    get "/api/v1/remote/relay", headers: as_device("tv-1")
    expect(response).to have_http_status(:no_content)
  end

  context "with Relay connected" do
    before { stub_const("ENV", ENV.to_h.merge(relay_env)) }

    it "gives a screen a login for its own doorbell, and only to one that can be played to" do
      get "/api/v1/remote/relay", headers: as_device("phone")
      expect(response).to have_http_status(:no_content)

      tv = screen
      get "/api/v1/remote/relay", headers: as_device("tv-1")
      expect(json).to include("url" => "wss://relay.example.home/mqtt", "username" => "stream",
        "client_id" => "stream-screen-#{tv.id}", "bell_topic" => "apps/stream/screens/#{tv.id}/bell",
        "presence_topic" => "apps/stream/screens/#{tv.id}/online")
      claims = JSON.parse(Base64.urlsafe_decode64(json["password"].delete_prefix("rt1.").rpartition(".").first))
      expect(claims["rules"]).to eq([
        { "pattern" => "apps/%u/screens/#{tv.id}/bell", "access" => "read" },
        { "pattern" => "apps/%u/screens/#{tv.id}/online", "access" => "write" }
      ])
    end

    it "rings the screen's doorbell with the command's id, and nothing of the command" do
      tv = screen
      bell = stub_request(:post, "http://relay:8080/api/v1/publish")
        .with(basic_auth: %w[stream pw]).to_return(status: 202)
      post "/api/v1/remote/devices/#{tv.id}/commands", params: { kind: "pause" }, headers: as_device("phone")
      expect(response).to have_http_status(:created)
      command = DeviceCommand.sole
      expect(bell.with(body: { topic: "apps/stream/screens/#{tv.id}/bell", payload: command.id.to_s, qos: 1, retain: false }.to_json))
        .to have_been_requested
    end

    it "still sends the command when Relay is down: the poll finds it" do
      tv = screen
      stub_request(:post, "http://relay:8080/api/v1/publish").to_return(status: 503)
      post "/api/v1/remote/devices/#{tv.id}/commands", params: { kind: "pause" }, headers: as_device("phone")
      expect(response).to have_http_status(:created)
      get "/api/v1/remote/commands", headers: as_device("tv-1")
      expect(json.map { |command| command["kind"] }).to eq(%w[pause])
    end
  end
end
