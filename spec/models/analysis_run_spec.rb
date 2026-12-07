# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe AnalysisRun do
  let(:household) { Household.create!(name: "Runs") }
  let(:library) { create_library(household: household, roots: build_root, kind: "shows") }
  let(:file) do
    MediaFile.create!(household: household, library: library, path: "/s/e1.mkv", size: 1, mtime: Time.current, state: "probed")
  end

  # A season's markers read "took" four hours that were mostly someone
  # watching (Glass, 2026-11): the time a step's reads stood still is told
  # apart from its work.
  it "times a step's work apart from the time its reads were held" do
    described_class.track(file, AnalysisRun::Step::Markers) do
      sleep 0.05
      ToolRunner.add_held(30.0)
    end

    run = described_class.find_by(media_file: file, step: "markers")
    expect(run).to have_attributes(status: "succeeded", held_ms: 30_000)
    expect(run.duration_ms).to be_between(0, 1_000)
  end

  it "records no wait for a step that wasn't held" do
    described_class.track(file, AnalysisRun::Step::Markers) { nil }

    expect(described_class.find_by(media_file: file, step: "markers")).to have_attributes(held_ms: 0)
  end
end
