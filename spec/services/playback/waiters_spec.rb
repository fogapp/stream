# typed: false
# frozen_string_literal: true

require "rails_helper"

# A Puma thread held waiting on the transcoder is one the API can't use:
# past half the pool, a wait is cut short.
RSpec.describe Playback::Waiters do
  before { stub_const("#{described_class}::LIMIT", 1) }

  it "lets a wait take its time until more than LIMIT are waiting, then only CROWDED_WAIT" do
    seen = []
    described_class.hold(20.0) do |allowed, crowded|
      seen << [ allowed, crowded ]
      described_class.hold(20.0) { |inner, inner_crowded| seen << [ inner, inner_crowded ] }
    end
    expect(seen).to eq([ [ 20.0, false ], [ described_class::CROWDED_WAIT, true ] ])
    expect(described_class.count).to eq(0)
  end

  it "frees its place however the wait ends" do
    expect { described_class.hold(1.0) { raise ArgumentError } }.to raise_error(ArgumentError)
    expect(described_class.count).to eq(0)
  end

  it "never lengthens a wait shorter than CROWDED_WAIT" do
    described_class.hold(5.0) do
      described_class.hold(0.5) { |allowed, _| expect(allowed).to eq(0.5) }
    end
  end
end
