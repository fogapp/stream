# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Creators::Identifier do
  include RequestHelpers

  let(:household) { create_household }
  let(:creator) { Creator.create!(household: household, name: "Northernlion", wikidata_id: "Q110665353") }

  def facts(kind) = creator.facts.reload.select { |fact| fact.kind == kind }

  before { allow(Youtube::YtDlp).to receive(:json).and_return(channel_listing) }

  it "fills in who they are, each fact with where it came from" do
    stub_wikidata(namesakes: { "NL" => 10 })
    described_class.new(creator).call

    expect(creator.reload).to have_attributes(real_name: "Ryan Letourneau", bio: "Ryan Letourneau is a Canadian streamer.", identify_error: nil,
      bio_source_url: "https://en.wikipedia.org/wiki/Northernlion", avatar_url: "https://yt3.ggpht.com/av", identified_at: be_present)
    # The channel that ended and the account struck out aren't theirs.
    expect(facts("channel").sole).to have_attributes(key: CreatorHelpers::NL, source: "wikidata", source_url: "https://www.wikidata.org/wiki/Q110665353")
    expect(facts("alias").to_h { |fact| [ fact.value, fact.namesakes ] }).to eq("Northernlion" => 1, "Ryan Letourneau" => 1, "NL" => 10)
    expect(facts("link").map(&:url)).to eq(%w[https://www.twitch.tv/northernlion https://northernlion.fandom.com/wiki/Northernlion
                                              https://youtube.fandom.com/wiki/Northernlion https://en.wikipedia.org/wiki/Northernlion])
    expect(facts("detail").to_h { |fact| [ fact.label, fact.value ] }).to include("Born" => "November 28, 1988", "Nationality" => "Canada")
    expect(enqueued_jobs.map { |job| job["job_class"] }).to include("SyncArtworkJob")

    subject = creator.as_subject
    expect(subject.channel_ids).to eq(Set[CreatorHelpers::NL])
    expect(subject.accounts).to eq([ "twitch.tv/northernlion" ])
  end

  it "never writes over what a person said, and drops what a source stopped saying" do
    stub_wikidata
    described_class.new(creator).call
    creator.update!(bio: "Plays Isaac.", locked_fields: [ "bio" ])
    twitch = facts("link").find { |fact| fact.platform == "twitch" }
    twitch.update!(value: "nl_alt", url: "https://www.twitch.tv/nl_alt", edited: true)
    facts("detail").find { |fact| fact.key == "born" }.update!(hidden: true)
    Creators::Facts.new(creator, CreatorFact::Source::Wikidata, nil).put(CreatorFact::Kind::Alias, "old name", "Old Name")

    described_class.new(creator.reload).call

    expect(creator.reload.bio).to eq("Plays Isaac.")
    expect(twitch.reload).to have_attributes(value: "nl_alt", edited: true)
    expect(facts("detail").find { |fact| fact.key == "born" }.hidden).to be(true)
    expect(facts("alias").map(&:value)).not_to include("Old Name")
  end

  it "says which source didn't answer, and keeps what it said before" do
    stub_wikidata
    described_class.new(creator).call
    stub_request(:get, CreatorHelpers::WIKIDATA).with(query: hash_including({})).to_return(status: 500)
    OutsideLimit.delete_all
    Rails.cache.clear
    allow(Youtube::YtDlp).to receive(:json).and_raise(Youtube::YtDlp::Error, "HTTP Error 429")

    described_class.new(creator.reload).call

    expect(creator.reload.identify_error).to include("Wikidata didn't answer", "YouTube didn't answer: HTTP Error 429")
    expect(facts("link")).not_to be_empty
  end

  it "asks Wikidata for the rest later when it has to be left alone, and says nothing went wrong" do
    stub_wikidata(namesakes: { "NL" => 10 })
    allow(Pace.wikimedia.class).to receive(:wikimedia).and_wrap_original do |original|
      original.call.tap { |pace| allow(pace).to receive(:spend) { (@asked = @asked.to_i + 1) > 4 ? raise(Pace::Wait.new("Wikimedia", 2.minutes.from_now)) : nil } }
    end
    IdentifyCreatorJob.perform_now(creator.id)
    expect(creator.reload).to have_attributes(identified_at: be_present, identify_error: nil, identify_left: [ "names" ], real_name: "Ryan Letourneau")
    expect(facts("alias").count { |fact| fact.data.key?("namesakes") }).to eq(1)
    expect(enqueued_jobs.find { |job| job["job_class"] == "IdentifyCreatorJob" }[:at]).to be_within(30).of(2.minutes.from_now.to_f)

    @asked = -10
    WebMock.reset_executed_requests!
    IdentifyCreatorJob.perform_now(creator.id)
    expect(creator.reload.identify_left).to eq([])
    expect(facts("alias").to_h { |fact| [ fact.value, fact.namesakes ] }).to eq("Northernlion" => 1, "Ryan Letourneau" => 1, "NL" => 10)
    # Only what was left: who they are wasn't asked again.
    expect(a_request(:get, CreatorHelpers::WIKIDATA).with(query: hash_including("action" => "wbgetentities"))).not_to have_been_made
  end

  describe "with web search set up" do
    before { WebSearchSetting.create!(household: household, url: "http://searxng.lan:8080") }

    def stub_web(*rows)
      stub_request(:get, "http://searxng.lan:8080/search").with(query: hash_including("format" => "json"))
        .to_return(status: 200, body: { results: rows.map { |title, url, content| { title: title, url: url, content: content } } }.to_json)
    end

    it "keeps what's written about them, not posts, filler or strangers, and learns accounts that carry their name" do
      stub_wikidata
      stub_web([ "Northernlion gives advice to indie devs", "https://www.polygon.com/nl-advice", "On YouTube" ],
        [ "Northernlion - YouTube", "https://www.youtube.com/@Northernlion", "" ], [ "Northernlion Net Worth 2026", "https://worth.example/nl", "" ],
        [ "Lions of the north", "https://zoo.example/lions", "" ], [ "Northernlion (@Northernlion) / X", "https://x.com/Northernlion", "" ],
        [ "Somebody", "https://www.tiktok.com/@somebody", "" ])
      described_class.new(creator).call

      expect(facts("article").sole).to have_attributes(label: "polygon.com", source: "web")
      expect(facts("link").select { |fact| fact.source == "web" }.map(&:url)).to eq([ "https://x.com/Northernlion" ])
    end

    it "asks more of a name other people have" do
      creator.update!(name: "bentz", wikidata_id: nil)
      Creators::Facts.new(creator, CreatorFact::Source::Person, nil).put(CreatorFact::Kind::Channel, "UC8NQaLVUn89CiDU3fjO8Ltg", "bentz")
      allow(Youtube::YtDlp).to receive(:json).and_return(channel_listing("UC8NQaLVUn89CiDU3fjO8Ltg", title: "bentz", handle: "@bentzedits"))
      stub_wikidata(namesakes: { "bentz" => 7 })
      stub_web([ "Rep. Cliff Bentz on the bill", "https://news.example/cliff", "The congressman said" ],
        [ "Who is bentz, the editor", "https://blog.example/bentz", "A YouTuber who cuts streams" ])
      described_class.new(creator).call

      expect(facts("article").map(&:label)).to eq([ "blog.example" ])
      expect(creator.reload).to have_attributes(wikidata_id: nil, bio: "Daily videos.")
    end
  end
end
