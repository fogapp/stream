# typed: false
# frozen_string_literal: true

require "rails_helper"

# The dot on the sidebar's cog: what in Settings wants a look.
RSpec.describe "Settings attention", type: :request do
  let(:household) { create_household }
  let(:admin) { create_user(household: household, role: "admin") }

  def attention(user = admin, headers: {})
    get "/api/v1/settings/attention", headers: auth_headers(user).merge(headers)
    json["items"]
  end

  it "names a library whose folder Stream can't see" do
    Dir.mktmpdir do |root|
      create_library(household: household, roots: root, name: "Movies")
      expect(attention).to eq([])
    end
    # The share went away.
    expect(attention).to eq([ { "section" => "libraries", "reason" => "Can't read the folder for Movies" } ])
  end

  it "names a job whose latest run failed, until a later run succeeds" do
    label = ManagedJobs.find("produce_backup").label
    JobRun.create!(job_key: "produce_backup", trigger: "system", status: "failed", created_at: 2.minutes.ago)
    expect(attention).to eq([ { "section" => "jobs", "reason" => "#{label} failed" } ])

    JobRun.create!(job_key: "produce_backup", trigger: "system", status: "succeeded")
    expect(attention).to eq([])
  end

  it "reads every job's latest run in one query, however many jobs there are" do
    ManagedJobs::ALL.each do |definition|
      JobRun.create!(job_key: definition.key, trigger: "system", status: "failed", created_at: 2.minutes.ago)
      JobRun.create!(job_key: definition.key, trigger: "system", status: "succeeded")
    end
    JobRun.create!(job_key: "produce_backup", trigger: "system", status: "failed", created_at: 1.minute.from_now)

    runs = count_queries(matching: /FROM "job_runs"/) { attention }
    expect(runs.size).to eq(1)
    expect(attention).to eq([ { "section" => "jobs", "reason" => "#{ManagedJobs.find("produce_backup").label} failed" } ])
  end

  it "keeps jobs, an admin's console, from members, and answers nothing to a kid profile" do
    JobRun.create!(job_key: "produce_backup", trigger: "system", status: "failed")
    expect(attention(create_user(household: household))).to eq([])

    kid = Profile.create!(household: household, name: "Kid", kind: "kid", max_rating_age: 7)
    get "/api/v1/settings/attention", headers: auth_headers(admin).merge(profile_header(kid))
    expect(response).to have_http_status(:forbidden)
  end
end
