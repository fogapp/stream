# typed: strict
# frozen_string_literal: true

module Mcp
  module Tools
    class CreatorVideos < Base
      ROLES = T.let(Creators::Feed::ROLES, T::Array[String])
      MOST = 20

      tool_name "creator_videos"
      title "A creator's videos"
      description "With a creator: the newest videos they're in that a profile hasn't finished, whichever channel they're on, " \
        "with kinds and ids for play_on_screen. Without: the creators there's something to watch of."
      input_schema(
        properties: {
          creator: { type: "string", description: "A creator's name, e.g. \"Northernlion\"." },
          role: { type: "string", enum: ROLES, description: "Only their own videos, clips of them, full streams, or where they're a guest." },
          watched: { type: "boolean", description: "Include ones the profile has finished." }, profile: PROFILE_ARGUMENT
        }
      )
      annotations(title: "A creator's videos", read_only_hint: true, destructive_hint: false, idempotent_hint: true, open_world_hint: false)

      sig { override.returns(T::Boolean) }
      def self.read_only? = true

      sig do
        params(server_context: T.untyped, creator: T.untyped, role: T.untyped, watched: T.untyped, profile: T.untyped, _extra: T.untyped)
          .returns(MCP::Tool::Response)
      end
      def self.call(server_context:, creator: nil, role: nil, watched: false, profile: nil, **_extra)
        as_profile(server_context, profile) do |viewer|
          reachable = Creators::Feed.watchable.order(:name).to_a
          next json_response(profile: viewer.name, creators: listed(viewer, reachable)) if creator.to_s.strip.empty?

          found = Viewing::Search.creators(creator.to_s.strip).first
          raise NotFound, "No creator is called \"#{creator}\". #{reachable.any? ? "There's #{reachable.map(&:name).to_sentence}." : "There are none yet."}" if found.nil?

          videos = Creators::Feed.videos([ found.id ], role: role.to_s)
          videos = videos.where.not(id: WatchState.finished(viewer, "Video").select(:playable_id)) unless watched
          json_response(profile: viewer.name, creator: found.name,
            videos: videos.order(Arel.sql(Creators::Feed::NEWEST)).limit(MOST).includes(:channel).map { |video| playable_json(video).merge(uploaded: video.upload_date) })
        end
      rescue NotFound => e
        failure(e.message)
      end

      sig { params(viewer: Profile, creators: T::Array[Creator]).returns(T::Array[T::Hash[Symbol, T.untyped]]) }
      def self.listed(viewer, creators)
        counts = Creators::Feed.counts(viewer, creators)
        creators.map { |creator| { name: creator.name, **counts.fetch(creator.id, Creators::Feed::NONE) } }
      end
      private_class_method :listed
    end
  end
end
