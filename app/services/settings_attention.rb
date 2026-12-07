# typed: strict
# frozen_string_literal: true

# What in Settings wants a look, for the dot on the sidebar's cog (fog-ui
# SIDEBAR.md: `settings.attention`). Each item names the Settings section it
# belongs to, so the cog's menu can mark that section too. Only what a
# person can act on from Settings: playback trouble is the Playback page's
# health strip (Needs attention), not this.
module SettingsAttention
  extend T::Sig

  class Item < T::Struct
    # A Settings section's key in the URL (`?tab=`): libraries, jobs.
    const :section, String
    const :reason, String
  end

  sig { params(admin: T::Boolean).returns(T::Array[Item]) }
  def self.for(admin:)
    [ *unreadable_libraries, *(admin ? failed_jobs : []) ]
  end

  # A library whose folder Stream can't see: an unmounted NAS share, most
  # likely. The scanner would mark everything in it missing.
  sig { returns(T::Array[Item]) }
  def self.unreadable_libraries
    Library.order(:name).select { |library| library.kind_enum.folders? }.filter_map do |library|
      next if library.roots.all? { |root| StorageLocation.inspect_path(root, writable: false).ok }

      Item.new(section: "libraries", reason: "Can't read the folder for #{library.name}")
    end
  end

  # A server-wide job whose latest run failed. A later success clears it.
  sig { returns(T::Array[Item]) }
  def self.failed_jobs
    ManagedJobs::ALL.filter_map do |definition|
      latest = JobRun.where(job_key: definition.key).recent.first
      next unless latest&.status_enum == JobRun::Status::Failed

      Item.new(section: "jobs", reason: "#{definition.label} failed")
    end
  end
end
