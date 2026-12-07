# typed: false
# frozen_string_literal: true

require "rails_helper"

# How far along something asked of Hook is (PROPOSAL §7.9): the phase, the
# fraction, and Stream's own estimate of the time left.
RSpec.describe Hook::Progress do
  let(:now) { Time.zone.parse("2026-11-16 20:00:00") }

  def piece(status, percent: nil, started: nil, held: false, eta: nil)
    described_class::Piece.new(status: status, percent: percent, started_at: started && now - started, held: held,
      eta_at: eta && now + eta)
  end

  def phase(reading) = reading.phase.serialize

  describe ".film" do
    it "takes the download client's time left over its own guess" do
      reading = described_class.film(piece("downloading", percent: 40.0, started: 1.hour, eta: 90.seconds), now: now)
      expect(reading).to have_attributes(fraction: 0.4, eta_seconds: 90)

      queued = described_class.film(piece("downloading", eta: 10.minutes), now: now)
      expect(queued).to have_attributes(fraction: 0.0, eta_seconds: 600)
      expect(described_class.film(piece("downloading", percent: 99.0, eta: -20.seconds), now: now).eta_seconds).to eq(0)
    end

    it "carries a download's pace forward when the client gives none" do
      reading = described_class.film(piece("downloading", percent: 40.0, started: 4.minutes), now: now)
      expect(reading).to have_attributes(fraction: 0.4, eta_seconds: 360)
      expect(phase(reading)).to eq("downloading")
    end

    it "guesses nothing from a download that has barely begun, or has no start" do
      expect(described_class.film(piece("downloading", percent: 0.4, started: 1.minute), now: now).eta_seconds).to be_nil
      expect(described_class.film(piece("downloading", percent: 40.0), now: now).eta_seconds).to be_nil
      expect(described_class.film(piece("downloading"), now: now)).to have_attributes(fraction: 0.0, eta_seconds: nil)
    end

    it "reads Hook's statuses as the person waiting cares about them" do
      phases = %w[wanted searching grabbing importing delivering fulfilled unreleased needs_review unavailable paused something_new]
        .to_h { |status| [ status, phase(described_class.film(piece(status), now: now)) ] }
      expect(phases).to eq("wanted" => "looking", "searching" => "looking", "grabbing" => "looking", "importing" => "finishing",
        "delivering" => "finishing", "fulfilled" => "finishing", "unreleased" => "unreleased", "needs_review" => "stalled",
        "unavailable" => "stalled", "paused" => "stalled", "something_new" => "looking")
    end

    it "is available once Stream plays it, whatever Hook says" do
      expect(described_class.film(piece("downloading", percent: 10.0, held: true), now: now)).to have_attributes(fraction: 1.0, eta_seconds: nil)
    end
  end

  describe ".show" do
    it "is done when the last download in the client's queue is" do
      reading = described_class.show([ piece("downloading", percent: 60.0, eta: 3.minutes), piece("downloading", eta: 12.minutes) ], now: now)
      expect(reading).to have_attributes(fraction: 0.3, eta_seconds: 720)
    end

    it "is every episode together, and as long as the slowest download" do
      reading = described_class.show([ piece(nil, held: true), piece("downloading", percent: 50.0, started: 2.minutes),
        piece("downloading", percent: 20.0, started: 1.minute), piece("importing") ], now: now)
      expect(reading).to have_attributes(fraction: 0.675, eta_seconds: 240, total: 4, held: 1)
      expect(phase(reading)).to eq("downloading")
    end

    it "doesn't guess while an episode is still being looked for" do
      reading = described_class.show([ piece("downloading", percent: 50.0, started: 2.minutes), piece("wanted") ], now: now)
      expect(reading).to have_attributes(fraction: 0.25, eta_seconds: nil)
    end

    it "leaves out episodes that haven't aired" do
      reading = described_class.show([ piece(nil, held: true), piece("unreleased") ], now: now)
      expect(reading).to have_attributes(total: 1, held: 1, fraction: 1.0)
      expect(phase(reading)).to eq("available")
      expect(phase(described_class.show([ piece("unreleased") ], now: now))).to eq("unreleased")
    end

    it "is stalled only when nothing else is moving" do
      expect(phase(described_class.show([ piece("paused"), piece(nil, held: true) ], now: now))).to eq("stalled")
      expect(phase(described_class.show([ piece("paused"), piece("searching") ], now: now))).to eq("looking")
    end
  end
end
