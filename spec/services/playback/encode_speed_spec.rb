# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Playback::EncodeSpeed do
  step = described_class::Step
  none = Playback::Constraints::NONE

  it "gives up the preset first on a CPU, then height" do
    expect(described_class.next_step(none, height: 1080, software: true)).to eq(step::Faster)
    expect(described_class.next_step(none.with(faster: true), height: 1080, software: true)).to eq(step::Smaller)
  end

  it "only steps down in height on a hardware encoder" do
    expect(described_class.next_step(none, height: 1080, software: false)).to eq(step::Smaller)
  end

  it "has nothing left to give up at the floor" do
    expect(described_class.next_step(none.with(faster: true), height: 480, software: true)).to be_nil
    expect(described_class.next_step(none, height: nil, software: false)).to be_nil
  end

  it "steps a rung down the ladder, counting a height just over a rung as that rung" do
    expect(described_class.smaller_height(2160)).to eq(1440)
    expect(described_class.smaller_height(1080)).to eq(720)
    expect(described_class.smaller_height(1088)).to eq(720)
    expect(described_class.smaller_height(800)).to eq(720)
    expect(described_class.smaller_height(760)).to eq(480)
    expect(described_class.smaller_height(720)).to eq(480)
    expect(described_class.smaller_height(480)).to be_nil
  end
end
