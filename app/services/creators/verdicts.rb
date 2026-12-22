# typed: strict
# frozen_string_literal: true

module Creators
  # Takes in what someone said about videos found for a creator (PROPOSAL
  # §5.6). It counts at once: a bad match is set aside, and its file goes
  # if Stream fetched it. All of it can be undone.
  class Verdicts
    extend T::Sig

    Reason = CreatorVerdict::Reason
    # As alike as this is worth offering to set aside as well.
    ALIKE = 0.35
    MOST_ALIKE = 24

    sig { params(creator: Creator).void }
    def initialize(creator)
      @creator = creator
    end

    sig { params(videos: T::Array[CreatorVideo], reason: Reason, user: T.nilable(User)).returns(T::Array[CreatorVerdict]) }
    def give(videos, reason, user)
      gone = T.let([], T::Array[YoutubeDownload])
      verdicts = videos.map do |video|
        CreatorVerdict.transaction do
          verdict = write(video, reason, user)
          gone.concat(drop(video, verdict)) if verdict.bad?
          video.update!(ignored: verdict.bad?, picked_at: verdict.bad? ? nil : video.picked_at, hidden_by: nil)
          verdict.save!
          verdict
        end
      end
      Youtube::Removal.rescan(gone)
      TeachCreatorJob.perform_later(@creator.id)
      verdicts
    end

    sig { params(verdicts: T::Array[CreatorVerdict]).void }
    def undo(verdicts)
      verdicts.each do |verdict|
        CreatorVerdict.transaction do
          @creator.videos.where(youtube_id: verdict.youtube_id).update_all(ignored: false) # rubocop:disable Rails/SkipsModelValidations
          before = verdict.channel_rule_before
          @creator.channels.find_by(id: verdict.creator_channel_id)&.update!(rule: before) if before
          verdict.destroy!
        end
        next unless verdict.file_deleted

        YoutubeDownload.find_by(creator_or_channel(verdict))&.fetch_again!(kept: verdict.was_kept)
      end
      TeachCreatorJob.perform_later(@creator.id)
    end

    # Others somebody who said that about this one might say it about too:
    # the same sort of title, from the same sort of place.
    sig { params(video: CreatorVideo).returns(T::Array[CreatorVideo]) }
    def alike(video)
      others = @creator.videos.offered.where(role: Results::IN_IT).where.not(id: video.id).select(:id, :title, :creator_channel_id, :role, :score, :reasons, :duration, :short).to_a
      found = others.index_with { |other| Features.of(other) }
      counts = found.values.flat_map(&:keys).tally
      common = counts.transform_values { |count| count.to_f / [ others.size, 1 ].max }
      own = Features.of(video)
      near = found.transform_values { |features| Features.alike(own, features, common) }.select { |_, much| much >= ALIKE }
        .sort_by { |_, much| -much }.first(MOST_ALIKE).map { |other, _| other.id }
      @creator.videos.where(id: near).includes(:creator_channel).sort_by { |other| T.must(near.index(other.id)) }
    end

    # A bad match that was still downloading when it was called one.
    sig { void }
    def sweep
      bad = CreatorVerdict.unscoped.where(creator_id: @creator.id).where.not(reason: Reason::Good.serialize)
      late = @creator.downloads.where(state: YoutubeDownload::State::Done.serialize, youtube_id: bad.select(:youtube_id)).to_a
      gone = late.select { |row| Youtube::Removal.call(row) }
      bad.where(youtube_id: gone.map(&:youtube_id)).update_all(file_deleted: true) # rubocop:disable Rails/SkipsModelValidations
      Youtube::Removal.rescan(gone)
    end

    private

    sig { params(video: CreatorVideo, reason: Reason, user: T.nilable(User)).returns(CreatorVerdict) }
    def write(video, reason, user)
      verdict = CreatorVerdict.unscoped.find_or_initialize_by(creator_id: @creator.id, youtube_id: video.youtube_id)
      # Said again, it's what Stream thought before the first time that counts.
      if verdict.new_record?
        verdict.assign_attributes(household_id: @creator.household_id, features: Features.of(video), match_said: video.score, taste_said: video.taste_score)
      end
      verdict.assign_attributes(title: video.title, reason: reason.serialize, user: user, creator_channel_id: video.creator_channel_id, updated_at: Time.current)
      never_again(video, verdict) if reason == Reason::NeverThisChannel
      verdict
    end

    sig { params(video: CreatorVideo, verdict: CreatorVerdict).void }
    def never_again(video, verdict)
      channel = T.must(video.creator_channel)
      return if channel.rule_enum == CreatorChannel::Rule::Ignore

      verdict.channel_rule_before = channel.rule_enum.serialize
      channel.update!(rule: CreatorChannel::Rule::Ignore.serialize, rule_by_hand: true)
      Acquirer.new(@creator).call_off([ channel.id ])
    end

    # The file goes straight away, kept or not, if Stream fetched it; one
    # put there by hand has no row, and stays.
    sig { params(video: CreatorVideo, verdict: CreatorVerdict).returns(T::Array[YoutubeDownload]) }
    def drop(video, verdict)
      rows = YoutubeDownload.where(youtube_id: video.youtube_id).to_a
      rows.select { |row| row.state_enum == YoutubeDownload::State::Queued }.each do |row|
        row.update!(state: YoutubeDownload::State::Removed.serialize, finished_at: Time.current)
      end
      gone = rows.select { |row| row.state_enum == YoutubeDownload::State::Done && Youtube::Removal.call(row) }
      verdict.assign_attributes(file_deleted: true, was_kept: gone.any?(&:kept)) if gone.any?
      gone
    end

    sig { params(verdict: CreatorVerdict).returns(T::Hash[Symbol, T.untyped]) }
    def creator_or_channel(verdict) = { youtube_id: verdict.youtube_id, state: YoutubeDownload::State::Removed.serialize }
  end
end
