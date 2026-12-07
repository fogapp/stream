# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Playback::RunTelemetry do
  # Thirty 2 s GOPs.
  let(:plan) { instance_double(Playback::SegmentPlan, gop_count: 30) }
  let(:handle) { instance_double(Playback::Runner::LocalHandle, remote?: false) }
  let(:pace) { Playback::Pace.new(rate: 1.0, burst: 6.0, standby: true) }
  let(:run) do
    Playback::Supervisor::Run.new(session_id: "s1", handle: handle, start_gop: 0, frontier: 0, clock: 0.0,
      staging: Pathname.new("/nonexistent"), plan: plan, pace: pace)
  end

  before do
    allow(plan).to receive(:gop_start_ms) { |gop| gop * 2_000 }
    allow(Glass).to receive(:histogram)
    allow(Glass).to receive(:increment)
  end

  def made(gops)
    allow(run).to receive(:advance_frontier) { run.frontier = gops }
  end

  describe ".sample_speed" do
    it "reports how many times real time a run made film between two samples, tagged by what limits it" do
      made(2)
      expect(described_class.sample_speed(run, now: 100.0)).to be_nil

      made(7)
      expect(described_class.sample_speed(run, now: 110.0)).to eq(1.0)
      expect(Glass).to have_received(:histogram)
        .with("transcoder.speed", 1.0, unit: "x", tags: hash_including(standby: "true", converting: "false", placement: "local"))
    end

    it "skips a window too short to mean anything, a paused run, and a run at the film's end" do
      made(2)
      described_class.sample_speed(run, now: 100.0)
      made(3)
      expect(described_class.sample_speed(run, now: 101.0)).to be_nil

      run.paused = true
      made(10)
      expect(described_class.sample_speed(run, now: 120.0)).to be_nil

      run.paused = false
      made(30)
      expect(described_class.sample_speed(run, now: 140.0)).to be_nil
      expect(Glass).not_to have_received(:histogram)
    end
  end

  it "reports a launch with why it started and how it was paced" do
    session = instance_double(PlaybackSession, method_enum: PlaybackSession::Method::Remux)
    allow(Rails.event).to receive(:notify)

    described_class.launched(session, run, reason: described_class::Reason::Seek, encoder: "software", placement: "local")

    expect(Glass).to have_received(:increment)
      .with("transcoder.launches", tags: { reason: "seek", placement: "local", standby: "true", converting: "false" })
    expect(Rails.event).to have_received(:notify).with("transcoder.launch",
      hash_including(session: "s1", reason: "seek", method: "remux", rate: 1.0, burst: 6.0, standby: true, start_seconds: 0.0))
  end
end
