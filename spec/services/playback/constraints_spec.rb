# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Playback::Constraints do
  it "keeps a speed step on the stored decision and reads it back" do
    constraints = described_class.new(convert_video: true, faster: true, max_height: 720)
    expect(constraints.to_h).to eq("convert_video" => true, "faster" => true, "max_height" => 720)
    expect(described_class.from_h(constraints.to_h).serialize).to eq(constraints.serialize)
    expect(constraints).not_to be_none
  end

  it "reads anything that isn't a height as no limit" do
    expect(described_class.from_h("max_height" => "720").max_height).to be_nil
    expect(described_class.from_h("max_height" => 0).max_height).to be_nil
    expect(described_class.from_h(nil)).to be(described_class::NONE)
  end

  it "joins two sets of constraints to the shorter limit" do
    joined = described_class.new(no_direct: true, max_height: 1080) | described_class.new(faster: true, max_height: 720)
    expect(joined.serialize).to eq(described_class.new(no_direct: true, faster: true, max_height: 720).serialize)
    expect((described_class.new(software: true) | described_class::NONE).max_height).to be_nil
  end
end
