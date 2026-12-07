# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe Playback::Runner::LocalHandle do
  def zombie?(pid) = Open3.capture2("ps", "-o", "stat=", "-p", pid.to_s).first.strip.start_with?("Z")

  # A child that has exited but not been reaped still answers a signal 0:
  # a crashed ffmpeg must not pass for one still making what's waited on.
  it "isn't alive once its process has exited, reaped or not, and still says how it ended" do
    pid = Process.spawn("sh", "-c", "exit 3", pgroup: true)
    handle = described_class.new(pid: pid)
    Timeout.timeout(5) { sleep 0.02 until zombie?(pid) }

    expect(handle.alive?).to be(false)
    expect(handle.poll).to have_attributes(status: 3, success?: false)
    expect(handle.poll).to have_attributes(status: 3)
  end

  it "is alive while its process runs, paused or not" do
    pid = Process.spawn("sleep", "5", pgroup: true)
    handle = described_class.new(pid: pid)
    expect(handle.alive?).to be(true)
    handle.pause
    expect(handle.alive?).to be(true)
    expect(handle.poll).to be_nil
  ensure
    handle&.kill(wait: true)
  end
end
