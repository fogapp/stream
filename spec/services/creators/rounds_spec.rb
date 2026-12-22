# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Creators::Rounds do
  include RequestHelpers

  let(:household) { create_household }
  let(:seen) { [] }

  def creator(name, **given) = Creator.create!(household: household, name: name, identified_at: Time.current, **given)

  def watching(&block)
    allow(Creators::Discovery).to receive(:new) do |who|
      instance_double(Creators::Discovery).tap do |looking|
        %i[call check].each do |what|
          allow(looking).to receive(what) do
            seen << [ who.name, what ]
            block&.call(who)
            who.update!(scan_asked_at: nil, scan_started_at: nil, scan_next_at: 1.day.from_now, check_next_at: 1.hour.from_now)
          end
        end
      end
    end
  end

  it "does what somebody asked for first, then what's begun, then what's most overdue" do
    AppSetting.current.update!(scan_creators: true)
    creator("Fine", scan_next_at: 1.hour.from_now, check_next_at: 1.hour.from_now)
    creator("Look", scan_next_at: 1.hour.from_now, check_next_at: 1.minute.ago)
    creator("Due", scan_next_at: 1.day.ago)
    creator("Begun", scan_started_at: 1.hour.ago, scan_next_at: 1.hour.ago)
    creator("Asked", scan_asked_at: 1.minute.ago)
    Creator.create!(household: household, name: "Not looked up")
    watching
    described_class.new.call
    expect(seen).to eq([ [ "Asked", :call ], [ "Begun", :call ], [ "Due", :call ], [ "Look", :check ] ])
  end

  it "does only what's asked for when it isn't automatic" do
    creator("Due")
    creator("Asked", scan_asked_at: 1.minute.ago)
    watching
    described_class.new.call
    expect(seen).to eq([ [ "Asked", :call ] ])
  end

  it "stops when it's told to wait, and the next round goes on with the same one" do
    creator("First", scan_asked_at: 2.minutes.ago)
    creator("Second", scan_asked_at: 1.minute.ago)
    watching { raise Pace::Wait.new("YouTube", 1.hour.from_now) if seen.size == 1 }
    2.times { described_class.new.call }
    expect(seen.map(&:first)).to eq(%w[First First Second])
  end

  it "leaves one that breaks for a day, and doesn't go round and round with one" do
    broken = creator("Broken", scan_asked_at: 2.minutes.ago)
    watching { raise "broke" }
    expect { described_class.new.call }.to raise_error("broke")
    expect(broken.reload).to have_attributes(scan_asked_at: nil, scan_next_at: be > 20.hours.from_now)

    creator("Stuck", scan_asked_at: 1.minute.ago)
    allow(Creators::Discovery).to receive(:new).and_return(instance_double(Creators::Discovery, call: nil))
    described_class.new.call
    expect(Creators::Discovery).to have_received(:new).twice
  end

  describe "a real scan that has to stop" do
    let(:who) { creator("Northernlion", scan_asked_at: Time.current) }

    before do
      Creators::Facts.new(who, CreatorFact::Source::Wikidata, nil).then do |facts|
        facts.put(CreatorFact::Kind::Alias, "northernlion", "Northernlion", data: { "namesakes" => 1 })
        facts.put(CreatorFact::Kind::Channel, CreatorHelpers::NL, "Northernlion")
      end
      stub_feed(CreatorHelpers::NL, "Northernlion", [ "own00000001", "A run", "" ])
      stub_feed(FakeYoutube::HOST, "Some Podcast", [ "pod00000001", "Northernlion on our podcast", "" ])
      stub_youtube(searched: [ found_video("pod00000001", "Northernlion on our podcast", FakeYoutube::HOST, "Some Podcast") ],
        tabs: { CreatorHelpers::NL => [ { "id" => "own00000001", "title" => "A run", "duration" => 900, "timestamp" => 1.day.ago.to_i } ] })
    end

    it "goes on where it stopped, asking nothing twice" do
      asked = []
      answer = Youtube::YtDlp.method(:json)
      stops = 0
      allow(Youtube::YtDlp).to receive(:json).and_wrap_original do |_, url, *rest|
        # Every third question comes when there's no more to spend.
        if (asked.size + stops) % 3 == 2
          stops += 1
          raise Pace::Wait.new("YouTube", 5.minutes.from_now)
        end
        asked << url
        url.include?("/results?") ? { "entries" => url.include?("EgIQAg") ? [] : [ found_video("pod00000001", "Northernlion on our podcast", FakeYoutube::HOST, "Some Podcast") ] } : { "entries" => [] }
      end
      expect(answer).to be_present

      rounds = 0
      while who.reload.scan_asked_at && rounds < 10
        described_class.new.call
        rounds += 1
      end
      expect(rounds).to be_between(2, 5)
      expect(stops).to be_positive
      searches = asked.grep(/results/)
      expect(searches).to eq(searches.uniq)
      expect(who).to have_attributes(discovered_at: be_present, scan_started_at: nil, scan_done: [], scan_next_at: be > 20.hours.from_now, check_next_at: be_present)
      expect(who.videos.pluck(:youtube_id)).to contain_exactly("own00000001", "pod00000001")
    end

    it "searches less often while there's nothing new, and daily once there is" do
      described_class.new.call
      expect(who.reload.scan_every_hours).to eq(24)
      [ 48, 96, 168, 168 ].each do |hours|
        who.videos.update_all(created_at: 1.day.ago)
        who.update!(scan_asked_at: Time.current)
        described_class.new.call
        expect(who.reload.scan_every_hours).to eq(hours)
      end
      who.videos.where(youtube_id: "pod00000001").delete_all
      who.update!(scan_asked_at: Time.current)
      described_class.new.call
      expect(who.reload.scan_every_hours).to eq(24)
    end

    it "looks at a channel about as often as it posts" do
      described_class.new.call
      own = who.channels.find_by!(youtube_id: CreatorHelpers::NL)
      due = lambda do |*ages|
        stub_feed(CreatorHelpers::NL, "Northernlion", *ages.each_with_index.map { |age, n| [ "own0000001#{n}", "A run", "", age.ago ] })
        own.update!(rule: "ask", rule_by_hand: true, check_next_at: nil)
        Creators::Discovery.new(who.reload).check
        (own.reload.check_next_at - Time.current) / 1.hour
      end
      expect(due.call(1.hour, 2.hours, 3.hours, 4.hours, 5.hours)).to be_between(0.8, 1.2)
      expect(due.call(1.day, 2.days, 3.days, 4.days, 5.days)).to be_between(10, 14)
      expect(due.call(20.days, 40.days, 60.days)).to be_between(60, 84)
      expect(due.call(200.days)).to be_between(140, 195)
      own.update!(rule: "get")
      stub_feed(CreatorHelpers::NL, "Northernlion", [ "own00000019", "A run", "", 20.days.ago ])
      own.update!(check_next_at: nil)
      Creators::Discovery.new(who.reload).check
      expect(own.reload.check_next_at).to be < 14.hours.from_now
      expect(who.reload.check_next_at).to be <= own.check_next_at
    end

    it "still learns a new video's length when it had to stop before asking" do
      described_class.new.call
      stub_feed(CreatorHelpers::NL, "Northernlion", [ "own00000002", "Another run", "", 1.minute.ago ])
      who.channels.update_all(check_next_at: 1.minute.ago)
      allow(Youtube::YtDlp).to receive(:json).and_raise(Pace::Wait.new("YouTube", 1.hour.from_now))
      expect { Creators::Discovery.new(who.reload).check }.to raise_error(Pace::Wait)
      expect(who.videos.find_by(youtube_id: "own00000002").duration).to be_nil

      stub_youtube(tabs: { CreatorHelpers::NL => [ { "id" => "own00000002", "title" => "Another run", "duration" => 700, "timestamp" => Time.current.to_i } ] })
      Creators::Discovery.new(who.reload).check
      expect(who.videos.find_by(youtube_id: "own00000002").duration).to eq(700.0)
    end
  end
end
