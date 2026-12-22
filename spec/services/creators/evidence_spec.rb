# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Creators::Evidence do
  def name(text, namesakes = 1) = Creators::Subject::Name.new(text: text, namesakes: namesakes)

  let(:subject_) do
    Creators::Subject.new(names: [ name("Northernlion"), name("Ryan Letourneau"), name("NL", 10) ], channel_ids: Set["UCown"],
      handles: [ "Northernlion" ], accounts: [ "twitch.tv/northernlion" ])
  end
  let(:dream) do
    Creators::Subject.new(names: [ name("Dream", 16), name("DreamWasTaken") ], channel_ids: Set["UCdream"], topics: Set["minecraft"])
  end
  let(:clips) { Creators::Evidence::Profile.new(uploads: 15, linked: 1.0, named: 0.2) }

  def item(title, channel: "UCother", description: nil, duration: 600.0)
    Creators::Evidence::Item.new(title: title, channel_id: channel, description: description, duration: duration)
  end

  def judge(title, who: subject_, profile: nil, **) = described_class.judge(who, item(title, **), profile)

  it "takes their own channel as theirs" do
    judgement = judge("Untitled", channel: "UCown")
    expect(judgement.role).to eq(Creators::Role::Official)
    expect(judgement).to be_sure
  end

  it "is sure of a channel whose uploads credit them, and says why" do
    judgement = judge("he's a conversation landmine", profile: clips)
    expect(judgement.role).to eq(Creators::Role::Clips)
    expect(judgement).to be_sure
    expect(judgement.reasons.map(&:text)).to include("100% of the channel's recent uploads link to them")
  end

  it "reads who is talking about whom" do
    expect(judge("Northernlion talks about Dan", profile: clips)).to be_sure
    about = judge("Two streamers talk about Northernlion", profile: clips)
    expect(about).to be_unsure
  end

  it "asks about a guest spot, and sets aside a video about them" do
    guest = judge("antediluvian (ft. @Northernlion)")
    expect(guest.role).to eq(Creators::Role::Guest)
    expect(judge("The Northernlion Situation is Crazy").role).to eq(Creators::Role::About)
  end

  it "never trusts a shared name alone" do
    expect(judge("A dream I had", who: dream).score).to be < described_class::UNSURE
    expect(judge("Can he beat Dream in Minecraft?", who: dream)).to be_unsure
  end

  it "doesn't read a short name as one" do
    expect(judge("NL plays Isaac").role).to eq(Creators::Role::Unrelated)
  end

  it "keeps full streams apart, and long edits out of them" do
    expect(judge("whole thing", profile: clips, duration: 4 * 3600.0).role).to eq(Creators::Role::FullStream)
    expect(judge("21 Dec - Unofficial VOD", profile: clips).role).to eq(Creators::Role::FullStream)
    expect(judge("Bits and Banter", profile: clips, duration: 2.1 * 3600).role).to eq(Creators::Role::Clips)
  end

  it "asks about a show whose description names them" do
    profile = described_class.profile(subject_, [ [ "Episode 4", "" ] ], about: "A show starring @northernlion")
    expect(judge("Chatting", profile: profile)).to be_unsure
  end

  it "doesn't take a longer account for theirs" do
    expect(subject_.linked?("twitch.tv/northernlionfan")).to be(false)
    expect(subject_.linked?("Live at https://twitch.tv/northernlion.")).to be(true)
    expect(subject_.linked?("mail me@northernlion")).to be(false)
  end

  describe "on real videos" do
    reports = Rails.root.glob("spec/fixtures/creators/*.json").map { |path| Creators::Evaluation.run(JSON.parse(path.read)) }

    it "is right at least 95% of the time it's sure" do
      sure = reports.sum(&:sure)
      expect(sure).to be >= 75
      expect(reports.sum(&:sure_right).to_f / sure).to be >= 0.95
    end

    reports.each do |report|
      it "holds for #{report.name}" do
        expect(report.precision).to be >= 0.95
      end
    end
  end
end
