# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Libraries::Parallel do
  it "maps in order, a few at a time" do
    expect(described_class.map((1..50).to_a) { |n| n * 2 }).to eq((1..50).map { |n| n * 2 })
  end

  it "keeps a result that is itself a list as one result" do
    expect(described_class.map(%w[a b c]) { |name| [ name, name.upcase ] }).to eq([ %w[a A], %w[b B], %w[c C] ])
  end

  # One set of threads for the process, not new ones for each map: a walk
  # maps once a folder.
  it "runs every map on the same few threads" do
    names = Array.new(20) { described_class.map((1..16).to_a) { Thread.current.name } }.flatten.uniq

    expect(names.size).to be <= described_class::AT_ONCE
    expect(names).to all(start_with("libraries-parallel-"))
  end

  it "raises what the block raised, and carries on answering after it" do
    expect { described_class.map([ 1, 2, 3 ]) { |n| n == 2 ? raise(Errno::EIO) : n } }.to raise_error(Errno::EIO)

    expect(described_class.map([ 1, 2, 3 ]) { |n| n + 1 }).to eq([ 2, 3, 4 ])
  end
end
