# typed: false
# frozen_string_literal: true

require "rails_helper"

RSpec.describe "Saying a creator's video is a bad match", type: :request do
  let(:household) { create_household }
  let(:user) { create_user(household: household, role: "admin") }
  let(:headers) { auth_headers(user) }
  let(:creator) { Creator.create!(household: household, name: "Northernlion") }
  let(:path) { "/api/v1/creators/#{creator.id}" }
  let(:clips) { creator.channels.create!(household: household, title: "Clips", youtube_id: FakeYoutube::FAN, role: "clips", rule: "get") }
  let(:root) { build_root }
  let(:library) { create_library(household: household, roots: root, kind: "channels", name: "YouTube").tap { |made| made.update!(download_root: root) } }
  let(:folder) { Channel.create!(household: household, library: library, folder: "Clips", title: "Clips", youtube_id: FakeYoutube::FAN) }

  def video(id, title = id, **given)
    creator.videos.create!(household: household, creator_channel: clips, youtube_id: id.ljust(11, "0"), title: title, role: "clips", score: 0.95, duration: 300, **given)
  end

  def fetched(video, **given)
    path = File.join(root, "Clips", "#{video.youtube_id}.mp4")
    FileUtils.mkdir_p(File.dirname(path))
    File.write(path, "x")
    folder.youtube_downloads.create!(household: household, creator: creator, source: "creator", youtube_id: video.youtube_id, state: "done", path: path, bytes: 1, **given)
  end

  def say(videos, reason) = post("#{path}/verdicts", params: { ids: Array(videos).map(&:id), reason: reason }, headers: headers, as: :json).then { json["ids"] }

  it "deletes the file whatever the reason, kept or not, and undoing fetches it again", :changes_library_root do
    row = fetched(bad = video("bad"), kept: true)
    file = MediaFile.create!(household: household, library: library, path: row.path, size: 1, mtime: Time.current)
    ids = say(bad, "duplicate")
    expect(response).to have_http_status(:created)
    expect(File.exist?(row.path)).to be(false)
    expect(row.reload.state).to eq("removed")
    expect(bad.reload.ignored).to be(true)
    # The folder's empty now, which a scan would take for a missing share.
    expect(file.reload.state).to eq("missing")
    expect(enqueued_jobs.map { |job| job["job_class"] }).to include("ScanLibraryJob", "TeachCreatorJob")

    post "#{path}/verdicts/undo", params: { ids: ids }, headers: headers, as: :json
    expect(row.reload).to have_attributes(state: "queued", kept: true)
    expect(bad.reload.ignored).to be(false)
    expect(CreatorVerdict.count).to eq(0)
  end

  it "never deletes a file Stream didn't fetch, or one outside the download folder", :changes_library_root do
    mine = video("mine")
    own = File.join(root, "Clips", "mine.mp4")
    FileUtils.mkdir_p(File.dirname(own))
    File.write(own, "x")
    Video.create!(household: household, library: library, channel: folder, title: "Mine", source: "youtube", youtube_id: mine.youtube_id)
    outside = Tempfile.create("elsewhere")
    odd = fetched(video("odd")).tap { |row| row.update!(path: outside.path) }
    say([ mine, creator.videos.find_by!(youtube_id: odd.youtube_id) ], "not_them")
    expect([ own, outside.path ].map { |file| File.exist?(file) }).to all(be(true))
    expect(CreatorVerdict.pluck(:file_deleted)).to eq([ false, false ])
  ensure
    File.unlink(outside.path) if outside
  end

  it "catches one that was still downloading", :changes_library_root do
    row = fetched(bad = video("bad"), state: "downloading")
    say(bad, "poor_edit")
    expect(row.reload.state).to eq("downloading")
    row.update!(state: "done")
    FetchForCreatorJob.perform_now(creator.id)
    expect(row.reload.state).to eq("removed")
    expect(File.exist?(row.path)).to be(false)
    expect(CreatorVerdict.sole.file_deleted).to be(true)
  end

  it "stops a channel for good, and puts its rule back when undone" do
    ids = say(video("bad"), "never_this_channel")
    expect(clips.reload.rule).to eq("ignore")
    post "#{path}/verdicts/undo", params: { ids: ids }, headers: headers, as: :json
    expect(clips.reload.rule).to eq("get")
  end

  it "shows beforehand what else is like it" do
    bad = video("bad", "northernlion plays golf with friends hole one")
    video("same", "northernlion plays golf with friends hole nine")
    20.times { |i| video(format("other%02dx", i), "northernlion #{%w[isaac chess trivia balatro][i % 4]} run #{i}") }
    get "#{path}/verdicts/preview?video_id=#{bad.id}", headers: headers
    expect(json["channel"]).to eq("title" => "Clips", "videos" => 22)
    expect(json["downloaded"]).to be(false)
    expect(json["alike"].map { |row| row["youtube_id"] }).to eq(%w[same0000000])
  end

  it "says how it's doing" do
    say([ video("one"), video("two") ], "not_them")
    say(video("three"), "good")
    get "#{path}/verdicts", headers: headers
    expect(json).to include("verdicts" => 3)
    expect(json["months"].sole).to include("judged" => 3, "right" => 1)
    expect(json["models"].first).to include("kind" => "match", "version" => nil, "good" => 1, "bad" => 2, "needed" => 4)
    expect(json["recent"].first).to include("title" => "three", "reason" => "good")
  end

  it "takes bringing one back as saying it was right" do
    hidden = video("hidden", hidden_by: "taste")
    said = video("said")
    say(said, "not_them")
    patch "#{path}/videos", params: { ids: [ hidden.id, said.id ], ignored: false }, headers: headers, as: :json
    expect(CreatorVerdict.sole).to have_attributes(youtube_id: hidden.youtube_id, reason: "good")
    expect(creator.videos.offered.count).to eq(2)
  end

  it "says on the watch page whose it is, to admins only" do
    video("shown")
    shown = Video.create!(household: household, library: library, channel: folder, title: "Shown", source: "youtube", youtube_id: "shown000000")
    get "/api/v1/videos/#{shown.id}", headers: headers
    expect(json["creators"].sole).to include("id" => creator.id, "name" => "Northernlion", "verdict" => nil)
    get "/api/v1/videos/#{shown.id}", headers: auth_headers(create_user(household: household, email: "m@example.com", role: "member"))
    expect(json["creators"]).to eq([])
  end

  it "refuses a reason it doesn't know" do
    say(video("bad"), "because")
    expect(json).to eq("errors" => [ "Say what's wrong with it" ])
  end
end
