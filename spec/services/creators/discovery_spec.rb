# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Creators::Discovery do
  include RequestHelpers

  let(:household) { create_household }
  let(:creator) do
    Creator.create!(household: household, name: "Northernlion", identified_at: Time.current).tap do |made|
      facts = Creators::Facts.new(made, CreatorFact::Source::Wikidata, nil)
      facts.put(CreatorFact::Kind::Alias, "northernlion", "Northernlion", data: { "namesakes" => 1 })
      facts.put(CreatorFact::Kind::Alias, "northern", "Northern", data: { "namesakes" => 3 })
      facts.put(CreatorFact::Kind::Channel, CreatorHelpers::NL, "Northernlion", data: { "handle" => "@Northernlion" })
      facts.put(CreatorFact::Kind::Link, "twitch:northernlion", "northernlion", platform: CreatorFact::Platform::Twitch)
    end
  end
  let(:credit) { "Clips from https://www.twitch.tv/northernlion" }

  def video(id) = creator.videos.find_by(youtube_id: id)
  def channel(id) = creator.channels.find_by(youtube_id: id)

  # An own channel, an editor's, a podcast that had them on, and a stranger's.
  before do
    stub_feed(CreatorHelpers::NL, "Northernlion", [ "own00000001", "A good run (Balatro)", "With https://www.twitch.tv/dangheesling" ], [ "own00000002", "A bad run (Balatro)", "With https://www.twitch.tv/dangheesling" ])
    stub_feed(FakeYoutube::FAN, "The Library", [ "fan00000001", "he said that", credit, 2.hours.ago ], [ "fan00000002", "the bit", credit ], [ "fan00000003", "egg", credit, nil, true ])
    stub_feed(FakeYoutube::HOST, "Some Podcast", [ "pod00000001", "Northernlion on our podcast", "" ], [ "pod00000002", "Someone else", "" ], [ "pod00000003", "Nobody", "" ])
    stub_youtube(
      channels: [ { "id" => FakeYoutube::FAN, "title" => "The Library", "description" => "Northernlion bits", "channel_follower_count" => 325_000 } ],
      searched: [ found_video("pod00000001", "Northernlion on our podcast", FakeYoutube::HOST, "Some Podcast", seconds: 3700),
                  found_video("news0000001", "Northern weather", FakeYoutube::STRANGER, "Weather"),
                  found_video("news0000002", "The Northernlion situation is worse", FakeYoutube::STRANGER, "Weather") ],
      tabs: { CreatorHelpers::NL => [ { "id" => "own00000001", "title" => "A good run (Balatro)", "duration" => 1800, "timestamp" => 2.days.ago.to_i }, { "id" => "own00000009", "title" => "Soon", "live_status" => "is_upcoming" } ],
              FakeYoutube::FAN => [ { "id" => "fan00000001", "title" => "he said that", "duration" => 300, "timestamp" => 9.days.ago.to_i }, { "id" => "fan00000099", "title" => "stream", "duration" => 4 * 3600, "timestamp" => 9.days.ago.to_i } ] }
    )
    stub_feed(FakeYoutube::STRANGER, "Weather", [ "news0000003", "Sleet", "" ], [ "news0000004", "Hail", "" ], [ "news0000005", "Fog", "" ])
  end

  it "finds their channels, the ones about them, and one-off appearances, each with why" do
    described_class.new(creator).call
    creator.reload

    expect(creator).to have_attributes(discover_error: nil, discovered_at: be_present)
    expect(channel(CreatorHelpers::NL)).to have_attributes(role: "official", rule: "get")
    expect(channel(FakeYoutube::FAN)).to have_attributes(role: "clips", rule: "ask", subscribers: 325_000, linked: 1.0, listed_at: be_present)
    expect(channel(FakeYoutube::FAN).reasons.map { |reason| reason["text"] }).to include("100% of the channel's recent uploads link to them")
    expect(channel(FakeYoutube::HOST)).to have_attributes(role: "guest", rule: "ask", listed_at: nil)
    expect(channel(FakeYoutube::STRANGER).role).to eq("about")

    # The feed's minute beats a listing's "9 days ago"; the listing's length fills in.
    expect(video("fan00000001")).to have_attributes(role: "clips", duration: 300.0, published_at: be_within(1.minute).of(2.hours.ago), score: be >= Creators::Evidence::SURE)
    expect(video("fan00000003").short).to be(true)
    expect(video("fan00000099").role).to eq("full_stream")
    expect(video("pod00000001")).to have_attributes(role: "guest", score: 0.75)
    expect(video("news0000002").role).to eq("about")
    # Not kept: nothing of theirs, or not out yet. "Northern" isn't a name to go by when Northernlion is.
    expect(%w[pod00000002 news0000001 own00000009].map { |id| video(id) }).to all(be_nil)
    expect(creator.around).to eq("people" => [ { "name" => "dangheesling", "url" => "https://www.twitch.tv/dangheesling", "videos" => 2 } ],
      "topics" => [ { "name" => "Balatro", "videos" => 2 } ])
  end

  it "keeps what a person decided, and doesn't look at a channel they ignored" do
    described_class.new(creator).call
    channel(CreatorHelpers::NL).update!(rule: "ask", rule_by_hand: true)
    channel(FakeYoutube::FAN).update!(rule: "ignore", rule_by_hand: true)
    video("pod00000001").update!(ignored: true)
    WebMock.reset_executed_requests!
    described_class.new(creator.reload).call

    expect(channel(CreatorHelpers::NL).rule).to eq("ask")
    expect(channel(FakeYoutube::FAN).rule).to eq("ignore")
    expect(video("pod00000001").ignored).to be(true)
    expect(a_request(:get, /channel_id=#{FakeYoutube::FAN}/)).not_to have_been_made
  end

  it "checks the known channels' feeds when they're due, and lists one only when it has something new" do
    described_class.new(creator).call
    listings = lambda do
      RSpec::Mocks.space.proxy_for(Youtube::YtDlp).reset
      stub_youtube(tabs: { FakeYoutube::FAN => [ { "id" => "fan00000004", "title" => "new bit", "duration" => 200 } ] })
      creator.channels.update_all(check_next_at: 1.minute.ago)
      described_class.new(creator.reload).check
    end
    listings.call
    expect(Youtube::YtDlp).not_to have_received(:json)

    stub_feed(FakeYoutube::FAN, "The Library", [ "fan00000004", "new bit", credit, 1.minute.ago ], [ "fan00000001", "he said that", credit ], [ "fan00000002", "the bit", credit ])
    listings.call
    expect(video("fan00000004")).to have_attributes(role: "clips", duration: 200.0)
  end

  it "goes on past a channel that doesn't answer, and says so" do
    stub_request(:get, "https://www.youtube.com/feeds/videos.xml?channel_id=#{FakeYoutube::FAN}").to_return(status: 500)
    described_class.new(creator).call
    expect(channel(FakeYoutube::FAN)).to have_attributes(check_error: be_present)
    expect(creator.reload.discover_error).to include("The Library couldn't be checked")
    expect(video("pod00000001")).to be_present
  end

  it "says a cause once, however much it stopped" do
    allow(Youtube::YtDlp).to receive(:json).and_raise(Youtube::YtDlp::Error, "Sign in to confirm you're not a bot")
    described_class.new(creator).call
    expect(creator.reload.discover_error.scan("not a bot").size).to eq(1)
  end

  describe "with the household's models" do
    def decided(yes, what)
      { answers: { in_it: { noul: yes }, what: { probabilities: { clips: 0, guest: 0, about: 0, unrelated: 0 }.merge(what => 0.9) } } }.to_json
    end

    before do
      stub_const("ENV", ENV.to_h.merge("THINK_URL" => "http://think.lan", "THINK_API_KEY" => "key"))
    end

    it "asks about what's unsure once, and lets the answer move it but never make it sure" do
      asked = stub_request(:post, "http://think.lan/v1/systemone").to_return(status: 200, body: decided(0.95, :guest))
      described_class.new(creator).call
      expect(asked).to have_been_requested.once
      expect(video("pod00000001")).to have_attributes(score: Creators::Judge::MODEL_YES, model_asked_at: be_present)
      expect(video("pod00000001").score).to be < Creators::Evidence::SURE
      expect(video("pod00000001").reasons.last["text"]).to eq("Your household's model thinks they're in it")
    end

    it "sets aside what the model says isn't them" do
      stub_request(:post, "http://think.lan/v1/systemone").to_return(status: 200, body: decided(0.05, :about))
      described_class.new(creator).call
      expect(video("pod00000001")).to have_attributes(role: "about", score: Creators::Judge::MODEL_NO)
    end

    it "waits when no machine is free" do
      stub_request(:post, "http://think.lan/v1/systemone").to_return(status: 503)
      described_class.new(creator).call
      expect(video("pod00000001")).to have_attributes(score: 0.75, model_asked_at: nil)
      expect(creator.reload.discover_error).to be_nil
    end
  end
end
