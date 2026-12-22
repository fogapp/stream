# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Creators::Teacher do
  include RequestHelpers

  let(:household) { create_household }
  let(:user) { create_user(household: household) }
  let(:creator) { Creator.create!(household: household, name: "Northernlion").tap { |made| Creators::Facts.new(made, CreatorFact::Source::Person, nil).put(CreatorFact::Kind::Alias, "northernlion", "Northernlion", data: { "namesakes" => 1 }) } }
  let(:clips) { creator.channels.create!(household: household, title: "Clips", youtube_id: FakeYoutube::FAN, uploads: 15, linked: 1.0, named: 0.0, hosted: false) }
  let(:tutorials) { creator.channels.create!(household: household, title: "Lion Guides", youtube_id: FakeYoutube::HOST, uploads: 15, linked: 0.7, named: 0.0, hosted: false) }

  def video(on, title, **given)
    @made = (@made || 0) + 1
    creator.videos.create!(household: household, creator_channel: on, youtube_id: format("video%06d", @made), title: title, role: "clips", score: 0.88, duration: 600,
      reasons: [ { "kind" => "channel", "text" => "" } ], **given)
  end

  def say(videos, reason) = Creators::Verdicts.new(creator).give(Array(videos), CreatorVerdict::Reason.deserialize(reason), user)
  def current(kind) = CreatorModel.find_by(creator: creator, kind: kind, current: true)

  it "learns whose channel isn't, and sets the rest of it aside" do
    good = Array.new(6) { |i| video(clips, "the bit number #{i}") }
    bad = Array.new(6) { |i| video(tutorials, "how to train a lion part #{i}") }
    left = video(tutorials, "how to train a lion again")
    mine = video(clips, "the bit again")
    say(good, "good")
    say(bad.first(3), "not_them")
    expect { described_class.new(creator).call }.not_to change(CreatorModel, :count)

    say(bad.last(3), "not_them")
    TeachCreatorJob.perform_now(creator.id)
    expect(current("match")).to have_attributes(version: 1, examples: 12, right: 1.0, right_without: 0.5)
    expect(left.reload).to have_attributes(hidden_by: "match", role: "clips")
    expect(left.reasons.last["text"]).to eq("Like ones you said aren't them")
    expect(mine.reload.hidden_by).to be_nil
    expect(creator.videos.offered).to include(mine).and(satisfy { |rows| rows.exclude?(left) })
    # What was said about them isn't what was said about taste.
    expect(mine.taste_score).to be_nil
  end

  it "learns taste apart from who it is, on their own channel too" do
    creator.facts.create!(household: household, kind: "channel", key: CreatorHelpers::NL, value: "Northernlion", source: "person")
    own = creator.channels.create!(household: household, title: "Northernlion", youtube_id: CreatorHelpers::NL, role: "official")
    say(Array.new(5) { |i| video(own, "Golf with friends #{i}", role: "official", score: 1.0) }, "not_my_thing")
    say(Array.new(5) { |i| video(own, "Isaac run #{i}", role: "official", score: 1.0) }, "good")
    golf = video(own, "Golf with friends again", role: "official", score: 1.0)
    isaac = video(own, "Isaac run again", role: "official", score: 1.0)
    TeachCreatorJob.perform_now(creator.id)

    expect(current("taste").right).to be >= 0.9
    expect(current("match")).to be_nil
    expect(golf.reload).to have_attributes(hidden_by: "taste", score: 1.0, role: "official")
    expect(isaac.reload.hidden_by).to be_nil
    expect(isaac.taste_score).to be > golf.taste_score
  end

  it "takes what was picked as a quiet yes" do
    say(Array.new(4) { |i| video(tutorials, "guide #{i}") }, "poor_edit")
    library = create_library(household: household, roots: build_root, kind: "channels", name: "YouTube")
    folder = Channel.create!(household: household, library: library, folder: "Clips", title: "Clips")
    Array.new(4) { |i| video(clips, "the bit #{i}") }.each { |row| folder.youtube_downloads.create!(household: household, creator: creator, source: "creator", by_hand: true, youtube_id: row.youtube_id) }
    described_class.new(creator).call
    expect(current("taste").examples).to eq(8)
  end

  it "keeps what it has when it can't do better" do
    # Nothing tells these apart.
    12.times { |i| say(video(clips, "same title", duration: 600), i.even? ? "good" : "not_my_thing") }
    described_class.new(creator).call
    expect(CreatorModel.sole).to have_attributes(current: false, kind: "taste")

    # And one in use isn't replaced by one that does worse on what's new.
    old = creator.models.create!(household: household, kind: "taste", version: 2, current: true, weights: { "length:short" => 4.0, "always" => -2.0 }, examples: 9, right: 0.9, right_without: 0.5, created_at: 1.minute.ago)
    CreatorVerdict.update_all(updated_at: 1.hour.ago)
    5.times { say(video(clips, "same title", duration: nil, short: true), "good") }
    described_class.new(creator).call
    expect(old.reload.current).to be(true)
  end

  it "settles a video someone spoke about, whatever the evidence says" do
    wrong = video(clips, "the bit")
    right = video(tutorials, "his guide")
    say(wrong, "not_them")
    say(right, "good")
    Creators::Judge.new(creator).call
    expect(wrong.reload).to have_attributes(role: "unrelated", score: 0.0, ignored: true)
    expect(right.reload).to have_attributes(role: "clips", score: 1.0)
  end
end
