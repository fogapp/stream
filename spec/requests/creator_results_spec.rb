# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe "What was found for a creator", type: :request do
  let(:household) { create_household }
  let(:headers) { auth_headers(create_user(household: household, role: "admin")) }
  let(:creator) { Creator.create!(household: household, name: "Northernlion", identified_at: 1.day.ago, discovered_at: 1.day.ago, seen_at: 1.hour.ago) }
  let(:path) { "/api/v1/creators/#{creator.id}" }

  def channel(title, youtube_id, **given)
    creator.channels.create!(household: household, title: title, youtube_id: youtube_id, **given)
  end

  def video(channel, id, **given)
    creator.videos.create!(household: household, creator_channel: channel, youtube_id: id, title: id, role: "clips", score: 0.9, duration: 600,
      published_at: 2.days.ago, created_at: 1.day.ago, **given)
  end

  def titles(query = "") = get("#{path}/videos?#{query}", headers: headers).then { json.map { |row| row["title"] } }

  let!(:clips) { channel("The Library", FakeYoutube::FAN, role: "clips", score: 1.0, subscribers: 325_000) }
  let!(:guest) { channel("Some Podcast", FakeYoutube::HOST, role: "guest", score: 0.7) }

  before do
    channel("Weather", FakeYoutube::STRANGER)
    video(clips, "newclip0001", created_at: 1.minute.ago, published_at: 1.hour.ago, views: 5)
    video(clips, "oldclip0001", published_at: 2.years.ago, views: 900, duration: 4000)
    video(clips, "stream00001", role: "full_stream", duration: 20_000)
    video(guest, "guest000001", role: "guest", score: 0.55, short: true, duration: nil)
    video(guest, "about000001", role: "about", score: 0.2)
    video(guest, "nothim00001", role: "unrelated", score: 0.3)
  end

  it "lists what they're in, with streams and talk about them kept apart" do
    expect(titles).to eq(%w[newclip0001 guest000001 oldclip0001])
    expect(titles("section=streams")).to eq(%w[stream00001])
    expect(titles("role=about")).to eq(%w[about000001])
    expect(titles("role=guest")).to eq(%w[guest000001])
    expect(titles("sort=views")).to eq(%w[oldclip0001 newclip0001 guest000001])
    expect(titles("length=hour")).to eq(%w[oldclip0001])
    expect(titles("length=short")).to eq(%w[guest000001])
    expect(titles("days=1")).to eq(%w[newclip0001])
    expect(titles("channel_id=#{guest.id}")).to eq(%w[guest000001])
    expect(titles("sort=drop+table&role=unrelated")).to eq(%w[newclip0001 guest000001 oldclip0001])
    expect(titles("per=1&page=2")).to eq(%w[guest000001])

    get "#{path}/videos", headers: headers
    expect(json.first).to include("new" => true, "judged" => true, "video_id" => nil, "url" => "https://www.youtube.com/watch?v=newclip0001")
    expect(json.second).to include("new" => false, "judged" => false)
  end

  it "names the other channels' cuts of a moment, and takes whose to prefer" do
    creator.videos.where(youtube_id: %w[newclip0001 guest000001]).update_all(moment: "guest000001", moment_by: "sound")
    get "#{path}/videos", headers: headers
    expect(json.first["moment"]).to include("heard" => true, "others" => [ include("title" => "guest000001", "channel" => "Some Podcast") ])
    expect(json.last["moment"]).to be_nil

    patch "#{path}/channels/preferred", params: { ids: [ clips.id ], preferred: true }, headers: headers
    expect(json.to_h { |row| row.values_at("title", "preferred") }).to include("The Library" => true, "Some Podcast" => false)
    patch "#{path}/channels/preferred", params: { ids: [ clips.id ] }, headers: headers
    expect(response).to have_http_status(:unprocessable_content)
  end

  it "says when a video or a channel is in the library already" do
    library = create_library(household: household, roots: build_root, kind: "channels", name: "YouTube")
    followed = Channel.create!(household: household, library: library, folder: "L", title: "L", youtube_id: FakeYoutube::FAN, tracked: true)
    mine = Video.create!(household: household, library: library, channel: followed, title: "Mine", source: "youtube", youtube_id: "newclip0001")

    get "#{path}/videos", headers: headers
    expect(json.first["video_id"]).to eq(mine.id)
    get "#{path}/channels", headers: headers
    expect(json.map { |row| row.values_at("title", "channel_id", "followed", "video_count") }).to eq([ [ "The Library", followed.id, true, 3 ], [ "Some Podcast", nil, false, 1 ] ])
    expect(json.first["recent"]).to eq(%w[newclip0001 stream00001 oldclip0001])
    expect(followed.reload.tracked).to be(true)
  end

  it "includes and ignores channels, and what's on an ignored one goes with it" do
    patch "#{path}/channels", params: { ids: [ clips.id ], rule: "ignore" }, headers: headers, as: :json
    expect(json.first).to include("rule" => "ignore")
    expect(clips.reload.rule_by_hand).to be(true)
    expect(titles).to eq(%w[guest000001])
    expect(titles("section=aside")).to contain_exactly("newclip0001", "oldclip0001", "stream00001")

    patch "#{path}/channels", params: { ids: [ clips.id ], rule: "get" }, headers: headers, as: :json
    expect(titles.size).to eq(3)
    patch "#{path}/channels", params: { ids: [ clips.id ], rule: "delete" }, headers: headers, as: :json
    expect(json).to eq("errors" => [ "Say what to do with them" ])
  end

  it "sets videos aside and brings them back" do
    ids = [ creator.videos.find_by!(youtube_id: "guest000001").id ]
    patch "#{path}/videos", params: { ids: ids, ignored: true }, headers: headers, as: :json
    expect(response).to have_http_status(:no_content)
    expect(titles("section=aside")).to eq(%w[guest000001])
    patch "#{path}/videos", params: { ids: ids, ignored: false }, headers: headers, as: :json
    expect(titles).to include("guest000001")
  end

  it "sums it up on the page, and forgets what was new once it's been seen" do
    get path, headers: headers
    expect(json["glance"]).to include("subscribers" => nil, "channels" => 2, "videos" => 3, "streams" => 1, "aside" => 0, "unjudged" => 1, "new" => 1)
    expect(json["glance"]["timeline"]["clips"].sum).to eq(1)
    get "/api/v1/creators", headers: headers
    expect(json.sole["new_count"]).to eq(1)

    post "#{path}/seen", headers: headers
    get "/api/v1/creators", headers: headers
    expect(json.sole["new_count"]).to eq(0)

    post "#{path}/discover", headers: headers
    expect(enqueued_jobs.last["job_class"]).to eq("DiscoverCreatorJob")
  end

  describe "downloading" do
    let(:pick) { [ creator.videos.find_by!(youtube_id: "stream00001").id ] }

    it "asks for what's picked, says it's coming, and calls it off" do
      post "#{path}/picks", params: { ids: pick }, headers: headers, as: :json
      expect(response).to have_http_status(:accepted)
      expect(enqueued_jobs.last["job_class"]).to eq("FetchForCreatorJob")
      get "#{path}/videos?section=streams", headers: headers
      expect(json.sole).to include("download" => "waiting", "bytes" => 20_000 * Creators::Budget::USUAL_RATE)

      post "#{path}/picks/cancel", params: { ids: pick }, headers: headers, as: :json
      get "#{path}/videos?section=streams", headers: headers
      expect(json.sole["download"]).to be_nil
    end

    it "includes a channel from as far back as it's told, and calls off what's queued when it's not" do
      root = build_root
      create_library(household: household, roots: root, kind: "channels", name: "YouTube").update!(download_root: root)
      get "#{path}/estimate", params: { ids: [ clips.id ] }, headers: headers
      expect(json.map { |choice| choice.values_at("since", "videos") }).to eq([ [ "new", 0 ], [ "month", 1 ], [ "year", 1 ], [ "all", 2 ] ])

      patch "#{path}/channels", params: { ids: [ clips.id ], rule: "get", since: "all" }, headers: headers, as: :json
      perform_enqueued_jobs(only: FetchForCreatorJob)
      expect(YoutubeDownload.pluck(:youtube_id)).to contain_exactly("newclip0001", "oldclip0001")
      # It holds what was found for them, so it isn't in the channel list.
      get "/api/v1/channels", headers: headers
      expect(json).to be_empty

      patch "#{path}/channels", params: { ids: [ clips.id ], rule: "ask" }, headers: headers, as: :json
      expect(YoutubeDownload.count).to eq(0)
      patch "#{path}/channels", params: { ids: [ clips.id ], rule: "get", since: "forever" }, headers: headers, as: :json
      expect(json).to eq("errors" => [ "Say how far back to go" ])
    end

    it "changes the budget, and refuses one that makes no sense" do
      patch path, params: { disk_budget_gb: 250, get_shorts: true }, headers: headers, as: :json
      expect(json).to include("disk_budget_gb" => 250, "get_shorts" => true, "locked_fields" => [])
      expect(json["disk"]).to include("used" => 0, "limit" => 250 * Creators::Budget::GIGABYTE, "waiting" => 0)
      patch path, params: { disk_budget_gb: 0 }, headers: headers, as: :json
      expect(response).to have_http_status(:unprocessable_content)
    end
  end

  it "goes with its household" do
    household.destroy!
    expect([ Creator, CreatorChannel, CreatorVideo ].sum { |kind| kind.where(household_id: household.id).count }).to eq(0)
  end

  it "searches for each creator once a day, and checks their channels every other hour of it, when that's automatic" do
    AppSetting.current.update!(scan_creators: true)
    fresh = Creator.create!(household: household, name: "New", identified_at: Time.current)
    Creator.create!(household: household, name: "Unknown yet")
    WatchCreatorsJob.perform_now
    creator.update!(discovered_at: 2.hours.ago)
    expect(enqueued_jobs.map { |job| [ job["job_class"], job["arguments"].first ] }).to contain_exactly([ "DiscoverCreatorJob", fresh.id ], [ "DiscoverCreatorJob", creator.id ])
    clear_enqueued_jobs
    fresh.update!(discovered_at: 1.hour.ago)
    WatchCreatorsJob.perform_now
    expect(enqueued_jobs.map { |job| job["job_class"] }).to eq(%w[CheckCreatorJob CheckCreatorJob])
  end
end
