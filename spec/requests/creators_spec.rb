# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe "Creators", type: :request do
  let(:household) { create_household }
  let(:admin) { create_user(household: household, role: "admin") }
  let(:headers) { auth_headers(admin) }

  def found(id, title, subscribers) = { "id" => id, "title" => title, "uploader_id" => "@#{title}", "channel_follower_count" => subscribers,
    "thumbnails" => [ { "url" => "//yt3.ggpht.com/#{title}", "width" => 176 } ] }

  def add(**given)
    post "/api/v1/creators", params: { name: "Northernlion", wikidata_id: "Q110665353", channel_ids: [ CreatorHelpers::NL ], **given }, headers: headers, as: :json
  end

  describe "finding someone" do
    it "puts who it is beside their channel, and lists the channels nobody claims" do
      stub_wikidata
      fan = "UC_O58Rr2DOskJvs9bArpLkQ"
      allow(Youtube::YtDlp).to receive(:json).with("https://www.youtube.com/results?search_query=northernlion&sp=EgIQAg%3D%3D", anything)
        .and_return("entries" => [ found(fan, "LibraryOfLetourneau", 325_000), found(CreatorHelpers::NL, "Northernlion", 1_400_000), found("UCkXqT1sYcVd0Nz5oW2mHb8A", "NL - Topic", nil) ])

      post "/api/v1/creators/search", params: { q: "northernlion" }, headers: headers, as: :json

      expect(json["problems"]).to eq([])
      expect(json["candidates"].map { |who| who.values_at("name", "wikidata_id", "creator_id") }).to eq([ [ "Northernlion", "Q110665353", nil ], [ "LibraryOfLetourneau", nil, nil ] ])
      expect(json["candidates"].first).to include("avatar_url" => "https://yt3.ggpht.com/Northernlion", "description" => "Canadian YouTuber")

      add
      post "/api/v1/creators/search", params: { q: "northernlion" }, headers: headers, as: :json
      expect(json["candidates"].first["creator_id"]).to eq(Creator.sole.id)
    end

    it "still lists channels when Wikidata doesn't answer, and says so" do
      stub_wikidata
      stub_request(:get, CreatorHelpers::WIKIDATA).with(query: hash_including({})).to_return(status: 500)
      allow(Youtube::YtDlp).to receive(:json).and_return("entries" => [ found(CreatorHelpers::NL, "Northernlion", 5) ])
      post "/api/v1/creators/search", params: { q: "northernlion" }, headers: headers, as: :json
      expect(json["candidates"].sole).to include("name" => "Northernlion", "wikidata_id" => nil)
      expect(json["problems"].sole).to include("Wikidata couldn't be searched")
    end
  end

  it "adds the one picked once, and looks them up" do
    add
    expect(response).to have_http_status(:created)
    expect(json).to include("name" => "Northernlion", "identified_at" => nil)
    expect(json["facts"]["channel"].sole).to include("key" => CreatorHelpers::NL)
    expect(enqueued_jobs.sole).to include("job_class" => "IdentifyCreatorJob")

    add(wikidata_id: nil)
    expect(json).to eq("errors" => [ "Northernlion is already here" ])
    add(wikidata_id: "nope", channel_ids: [ "https://evil.example" ])
    expect(json).to eq("errors" => [ "Pick who it is, or paste a link to their channel" ])

    get "/api/v1/creators", headers: headers
    expect(json.sole).to include("name" => "Northernlion", "avatar" => nil)
  end

  it "locks a field someone wrote, and unlocks it when asked" do
    add
    path = "/api/v1/creators/#{json["id"]}"
    patch path, params: { bio: "Plays Isaac." }, headers: headers, as: :json
    expect(json).to include("bio" => "Plays Isaac.", "locked_fields" => [ "bio" ])
    patch path, params: { unlock: [ "bio" ] }, headers: headers, as: :json
    expect(json["locked_fields"]).to eq([])
    patch path, params: { name: " " }, headers: headers, as: :json
    expect(response).to have_http_status(:unprocessable_content)

    delete path, headers: headers
    expect(response).to have_http_status(:no_content)
    expect(CreatorFact.count).to eq(0)
  end

  describe "facts" do
    before { add }

    let(:path) { "/api/v1/creators/#{Creator.sole.id}/facts" }

    def fact(**given)
      post path, params: given, headers: headers, as: :json
      json
    end

    it "takes a name, an account, a link, a detail and an article" do
      expect(fact(kind: "alias", value: "Egg")["facts"]["alias"].last).to include("value" => "Egg", "source" => "person", "shared_name" => false)
      expect(fact(kind: "link", platform: "twitch", value: "@northernlion")["facts"]["link"].last).to include("url" => "https://www.twitch.tv/northernlion")
      expect(fact(kind: "link", platform: "website", value: "nl.example/shop")["facts"]["link"].last).to include("url" => "https://nl.example/shop", "value" => "nl.example/shop")
      expect(fact(kind: "detail", label: "Based in", value: "Vancouver")["facts"]["detail"].last).to include("label" => "Based in")
      expect(fact(kind: "article", value: "An interview", url: "https://www.polygon.com/nl")["facts"]["article"].last).to include("label" => "polygon.com")
      expect(fact(kind: "article", value: "Bad", url: "javascript:alert(1)")).to eq("errors" => [ "That isn't a link" ])
      expect(fact(kind: "nonsense", value: "x")).to eq("errors" => [ "Say what kind of thing it is" ])
    end

    it "adds a channel by its link, as YouTube names it" do
      id = "UCkXqT1sYcVd0Nz5oW2mHb8A"
      allow(Youtube::YtDlp).to receive(:json).with("https://www.youtube.com/@nlvods/videos", anything).and_return(channel_listing(id, title: "NL VODs", handle: "@nlvods"))
      expect(fact(kind: "channel", value: "@nlvods")["facts"]["channel"].last).to include("key" => id, "value" => "NL VODs", "handle" => "@nlvods")
      expect(fact(kind: "channel", value: "https://youtu.be/Ql7w1yX7hbI")).to eq("errors" => [ "Paste the channel's link, like youtube.com/@name" ])
    end

    it "corrects one, hides one, and brings it back when added again" do
      id = fact(kind: "link", platform: "x", value: "wrong")["facts"]["link"].sole["id"]
      patch "#{path}/#{id}", params: { value: "northernlion" }, headers: headers, as: :json
      expect(json["facts"]["link"].sole).to include("url" => "https://x.com/northernlion", "edited" => true)

      channel = json["facts"]["channel"].sole["id"]
      patch "#{path}/#{channel}", params: { value: "Another" }, headers: headers, as: :json
      expect(json).to eq("errors" => [ "Hide this channel and add the right one" ])
      patch "#{path}/#{channel}", params: { hidden: true }, headers: headers, as: :json
      expect(json["facts"]["channel"].sole).to include("hidden" => true)
      expect(Creator.sole.as_subject.channel_ids).to be_empty
    end
  end

  describe "scanning" do
    let(:creator) { Creator.create!(household: household, name: "Northernlion", identified_at: Time.current) }

    def jobs = enqueued_jobs.map { |job| job["job_class"] }

    it "never looks by itself until it's told to" do
      creator
      [ WatchCreatorsJob, IdentifyCreatorsJob ].each(&:perform_now)
      allow(Creators::Identifier).to receive(:new).and_return(instance_double(Creators::Identifier, call: nil))
      IdentifyCreatorJob.perform_now(creator.id)
      creator.update!(discovered_at: 1.day.ago)
      post "/api/v1/creators/#{creator.id}/facts", params: { kind: "alias", value: "NL" }, headers: headers, as: :json
      expect(response).to have_http_status(:created)
      expect(jobs).to be_empty

      patch "/api/v1/youtube/creators", params: { enabled: true }, headers: headers, as: :json
      expect(json["creators"]).to include("automatic" => true, "count" => 1, "scanning" => 0)
      WatchCreatorsJob.perform_now
      expect(jobs).to eq(%w[DiscoverCreatorJob])
    end

    it "drops what was queued before it was turned off" do
      expect(Creators::Discovery).not_to receive(:new)
      DiscoverCreatorJob.perform_now(creator.id)
      CheckCreatorJob.perform_now(creator.id)
      expect(jobs).to be_empty
    end

    it "scans when asked, once however often it's asked" do
      2.times { post "/api/v1/creators/#{creator.id}/discover", headers: headers }
      Creator.create!(household: household, name: "Another", identified_at: Time.current)
      Creator.create!(household: household, name: "Not looked up")
      2.times { post "/api/v1/creators/scan", headers: headers }
      expect(json).to include("automatic" => false, "scanning" => 2, "count" => 3)
      expect(jobs).to eq(%w[DiscoverCreatorJob DiscoverCreatorJob])
      get "/api/v1/creators/#{creator.id}", headers: headers
      expect(json).to include("scanning" => true, "scans_automatically" => false)

      looked = instance_double(Creators::Discovery, call: nil)
      allow(Creators::Discovery).to receive(:new).and_return(looked)
      DiscoverCreatorJob.perform_now(creator.id, by_hand: true)
      expect(looked).to have_received(:call).once
      expect(creator.reload.scan_asked_at).to be_nil
    end

    it "can be asked again after one that failed, or was lost" do
      Creators::Scan.ask(Creator.where(id: creator.id))
      allow(Creators::Discovery).to receive(:new).and_raise("broke")
      expect { DiscoverCreatorJob.new.perform(creator.id, by_hand: true) }.to raise_error("broke")
      expect(Creators::Scan.ask(Creator.where(id: creator.id))).to eq(1)
      expect(Creators::Scan.ask(Creator.where(id: creator.id))).to eq(0)
      creator.update!(scan_asked_at: 7.hours.ago)
      expect(Creators::Scan.ask(Creator.where(id: creator.id))).to eq(1)
    end
  end
end
