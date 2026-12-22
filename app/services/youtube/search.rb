# typed: strict
# frozen_string_literal: true

module Youtube
  # YouTube's own search (PROPOSAL §5.6), listed without opening each
  # result: channels by name, or videos.
  module Search
    extend T::Sig

    class FoundChannel < T::Struct
      const :youtube_id, String
      const :title, String
      const :handle, T.nilable(String)
      const :description, T.nilable(String)
      const :subscribers, T.nilable(Integer)
      const :avatar_url, T.nilable(String)
    end

    class FoundVideo < T::Struct
      const :youtube_id, String
      const :title, String
      const :channel_id, String
      const :channel_title, String
      const :description, T.nilable(String)
      const :duration, T.nilable(Float)
      const :views, T.nilable(Integer)
      const :published_at, T.nilable(Time)
    end

    sig { params(query: String, limit: Integer).returns(T::Array[FoundChannel]) }
    def self.channels(query, limit: 20)
      list(query, Urls::SearchFor::Channels, limit).filter_map do |entry|
        id = entry["id"].to_s
        next unless id.match?(Urls::CHANNEL_ID)

        FoundChannel.new(youtube_id: id, title: (entry["title"] || entry["channel"] || id).to_s, handle: handle(entry),
          description: entry["description"].presence, subscribers: entry["channel_follower_count"]&.to_i, avatar_url: picture(entry))
      end
    end

    sig { params(query: String, limit: Integer, newest: T::Boolean).returns(T::Array[FoundVideo]) }
    def self.videos(query, limit: 50, newest: false)
      list(query, newest ? Urls::SearchFor::NewestVideos : Urls::SearchFor::Videos, limit).filter_map do |entry|
        id = entry["id"].to_s
        channel_id = entry["channel_id"].to_s
        next unless id.match?(Urls::VIDEO_ID) && channel_id.match?(Urls::CHANNEL_ID) && entry["title"].present?

        FoundVideo.new(youtube_id: id, title: entry["title"].to_s, channel_id: channel_id, channel_title: entry["channel"].to_s,
          description: entry["description"].presence, duration: entry["duration"]&.to_f, views: entry["view_count"]&.to_i,
          published_at: YtDlp.posted_at(entry))
      end
    end

    sig { params(query: String, what: Urls::SearchFor, limit: Integer).returns(T::Array[T::Hash[String, T.untyped]]) }
    def self.list(query, what, limit)
      Array(YtDlp.json(Urls.search_url(query, what), [ "--flat-playlist", *YtDlp::WITH_DATES, "--playlist-end", limit.to_s ])["entries"]).grep(Hash)
    end
    private_class_method :list

    sig { params(entry: T::Hash[String, T.untyped]).returns(T.nilable(String)) }
    def self.handle(entry) = [ entry["uploader_id"], entry["channel_handle"] ].map(&:to_s).find { |value| value.start_with?("@") }
    private_class_method :handle

    # The biggest picture; YouTube leaves the scheme off.
    sig { params(entry: T::Hash[String, T.untyped]).returns(T.nilable(String)) }
    def self.picture(entry)
      Array(entry["thumbnails"]).max_by { |thumb| thumb["width"].to_i }&.fetch("url", nil)&.to_s&.sub(%r{\A//}, "https://")
    end
    private_class_method :picture
  end
end
