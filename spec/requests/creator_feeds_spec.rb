# typed: false
# frozen_string_literal: true

require "rails_helper"

# Watching a creator (PROPOSAL §5.6): what's in the library they're in, for
# whoever's watching.
RSpec.describe "A creator's videos to watch", type: :request do
  let(:household) { create_household }
  let(:admin) { create_user(household: household, role: "admin") }
  let(:member) { create_user(household: household) }
  let(:headers) { auth_headers(member) }
  let(:profile) { Profile.default_for(household) }
  let(:creator) { Creator.create!(household: household, name: "Northernlion", bio: "A streamer.") }
  let(:path) { "/api/v1/creator_feeds/#{creator.id}" }
  let(:library) { create_library(household: household, roots: build_root, kind: "channels", name: "YouTube") }
  let(:clips) { channel("The Library") }

  def channel(title, home = library) = Channel.create!(household: household, library: home, folder: title, title: title)

  # A video in the library, found for the creator as `found` says.
  def video(title, on: clips, uploaded: Date.new(2026, 12, 1), **found)
    id = title.delete("^A-Za-z").first(11).ljust(11, "0")
    source = creator.channels.find_or_create_by!(household: household, youtube_id: "UC#{on.title.delete(' ')}", title: on.title, role: "clips", rule: "ask")
    creator.videos.create!({ household: household, creator_channel: source, youtube_id: id, title: title, role: "clips", score: 0.95, duration: 300 }.merge(found))
    Video.create!(household: household, library: on.library, channel: on, title: title, youtube_id: id, upload_date: uploaded, source: "youtube").tap do |made|
      file = MediaFile.create!(household: household, library: on.library, path: "/v/#{title}.mkv", size: 1, mtime: Time.current, state: "probed", duration_seconds: 600)
      made.editions.create!(media_file: file)
    end
  end

  def titles = json.map { |card| card["title"] }

  before { profile }

  it "gathers their videos from every channel, by what they are, newest first" do
    video("Old clip", uploaded: Date.new(2020, 1, 1))
    video("Whole stream", on: channel("Vods"), role: "full_stream")
    seen = video("Guest spot", on: channel("Someone else"), role: "guest", uploaded: Date.new(2026, 12, 20))
    video("Unsure one", score: 0.6)
    video("Bad match", ignored: true)
    video("A documentary", role: "about")
    video("A picked documentary", role: "about", picked_at: Time.current, uploaded: Date.new(2019, 1, 1))
    Playback::Progress.mark(profile, seen, watched: true)

    get "#{path}/videos", headers: headers
    expect(titles).to eq([ "Guest spot", "Whole stream", "Old clip", "A picked documentary" ])
    get "#{path}/videos", params: { role: "full_stream" }, headers: headers
    expect(titles).to eq([ "Whole stream" ])
    get "#{path}/videos", params: { unwatched: true, role: "guest" }, headers: headers
    expect(titles).to be_empty

    get path, headers: headers
    expect(json).to include("name" => "Northernlion", "video_count" => 4, "unwatched_count" => 3, "latest" => "2026-12-20", "followed" => false,
      "roles" => { "clips" => 1, "full_stream" => 1, "guest" => 1, "about" => 1 })
    get "/api/v1/search", params: { q: "northern" }, headers: headers
    expect(json["creators"].map { |found| found["title"] }).to eq([ "Northernlion" ])
  end

  it "is anyone's, once there's something to watch, and only the running of it an admin's" do
    get "/api/v1/creator_feeds", headers: headers
    expect(json).to be_empty
    get path, headers: headers
    expect(response).to have_http_status(:not_found)
    get path, headers: auth_headers(admin)
    expect(json["video_count"]).to eq(0)

    video("A clip")
    get "/api/v1/creator_feeds", headers: headers
    expect(json.first).to include("name" => "Northernlion", "video_count" => 1)
    get "/api/v1/creators/#{creator.id}", headers: headers
    expect(response).to have_http_status(:forbidden)
  end

  it "keeps to what a profile may see, and shows a kid no way out" do
    video("Not for them")
    allowed = video("For them", on: channel("Kids", create_library(household: household, roots: build_root, kind: "channels", name: "Kids")))
    creator.facts.create!(household: household, kind: "link", key: "twitch:x", value: "northernlion", platform: "twitch", url: "https://www.twitch.tv/northernlion", source: "wikidata")
    kid = Profile.create!(household: household, name: "Kid", kind: "kid", max_rating_age: 7, allow_unrated: true, library_ids: [ allowed.library_id ])

    get "#{path}/videos", headers: headers.merge("X-Stream-Profile" => ProfileTokens.issue(kid))
    expect(titles).to eq([ "For them" ])
    get path, headers: headers.merge("X-Stream-Profile" => ProfileTokens.issue(kid))
    expect(json).to include("video_count" => 1, "links" => [])
    get path, headers: headers
    expect(json["links"].map { |link| link["platform"] }).to eq([ "twitch" ])
  end

  it "gives whoever follows them a row on Home, without repeating a subscription's" do
    video("On its own")
    subscribed = channel("Subscribed")
    video("From a subscription", on: subscribed)
    ChannelSubscription.create!(profile: profile, channel: subscribed)
    get "/api/v1/home", headers: headers
    expect(json["hubs"].map { |hub| hub["key"] }).not_to include("creators")

    post "#{path}/follow", headers: headers
    expect(json).to eq("followed" => true)
    get "/api/v1/home", headers: headers
    row = json["hubs"].find { |hub| hub["key"] == "creators" }
    expect(row["items"].map { |card| card["title"] }).to eq([ "On its own" ])

    delete "#{path}/follow", headers: headers
    get path, headers: headers
    expect(json["followed"]).to be(false)
  end

  describe "telling whoever follows them" do
    around do |example|
      previous = ENV["NTFY_URL"]
      ENV["NTFY_URL"] = "http://ntfy.lan"
      example.run
    ensure
      ENV["NTFY_URL"] = previous
    end

    it "says once that something of theirs arrived, but not what a subscription says or they may not see" do
      profile.update!(ntfy_topic: "family-tv")
      kid = Profile.create!(household: household, name: "Kid", kind: "kid", max_rating_age: 7, ntfy_topic: "kid", library_ids: [])
      [ profile, kid ].each { |who| CreatorFollow.create!(profile: who, creator: creator) }
      subscribed = channel("Subscribed")
      ChannelSubscription.create!(profile: profile, channel: subscribed)
      video("From a subscription", on: subscribed)
      video("On its own")
      push = stub_request(:post, "http://ntfy.lan/").with(body: hash_including("topic" => "family-tv", "title" => "New from Northernlion", "message" => "On its own"))

      2.times { NotifyArrivalsJob.perform_now("creator", creator.id) }
      expect(push).to have_been_requested.once
      expect(WebMock).not_to have_requested(:post, "http://ntfy.lan/").with(body: hash_including("topic" => "kid"))
    end
  end

  it "tells admins of a channel that's turned up since, and nothing the first time" do
    allow(Creators::Discovery).to receive(:new).and_wrap_original do |_, who|
      instance_double(Creators::Discovery).tap do |discovery|
        allow(discovery).to receive(:call) do
          who.channels.create!(household: household, youtube_id: "UC#{who.channels.count}", title: "Clips #{who.channels.count}", role: "clips", rule: "ask")
          who.channels.create!(household: household, youtube_id: "UCguest#{who.channels.count}", title: "A guest spot", role: "guest", rule: "ask")
          who.update!(discovered_at: Time.current, scan_asked_at: nil)
        end
      end
    end
    admin
    member
    creator.update!(identified_at: Time.current, scan_asked_at: Time.current)
    WatchCreatorsJob.perform_now
    expect(Notification.count).to eq(0)
    creator.update!(identified_at: Time.current, scan_asked_at: Time.current)
    WatchCreatorsJob.perform_now
    expect(Notification.sole).to have_attributes(user: admin, title: "A new channel for Northernlion: Clips 2", path: "/creator/#{creator.id}?tab=channels")
  end
end
