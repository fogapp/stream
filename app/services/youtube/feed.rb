# typed: strict
# frozen_string_literal: true

module Youtube
  # A channel's public feed (PROPOSAL §5.6): its fifteen newest videos with
  # their whole descriptions, for one small request — so a channel can be
  # looked at every hour without opening it. It says nothing of length.
  class Feed
    extend T::Sig
    include UpstreamHttpClient

    class Error < UpstreamHttpClient::Error; end

    # Beside a page of the site.
    COST = 0.5

    class Entry < T::Struct
      const :youtube_id, String
      const :title, String
      const :description, T.nilable(String)
      const :published_at, T.nilable(Time)
      const :views, T.nilable(Integer)
      const :short, T::Boolean
    end

    class Listing < T::Struct
      const :title, String
      const :entries, T::Array[Entry]
    end

    sig { override.returns(String) }
    def service_name = "YouTube"

    sig { override.returns(T.class_of(UpstreamHttpClient::Error)) }
    def error_class = Error

    sig { params(channel_id: String).returns(Listing) }
    def read(channel_id)
      raise Error, "Not a channel id" unless channel_id.match?(Urls::CHANNEL_ID)

      Pace.youtube.spend(COST)
      doc = Nokogiri::XML(fetch(channel_id)) { |config| config.nonet }
      doc.remove_namespaces!
      Listing.new(title: doc.at_xpath("/feed/title")&.text.to_s.squish.presence || channel_id, entries: doc.xpath("/feed/entry").filter_map { |node| entry(node) })
    end

    private

    sig { params(channel_id: String).returns(String) }
    def fetch(channel_id)
      http_get("https://www.youtube.com/feeds/videos.xml?channel_id=#{channel_id}").body.to_s
    rescue UpstreamHttpClient::RateLimitError => e
      error = T.cast(e, UpstreamHttpClient::Error)
      Pace.youtube.refused(error.message, retry_after: error.retry_after)
      raise
    end

    sig { params(node: T.untyped).returns(T.nilable(Entry)) }
    def entry(node)
      said = ->(path) { node.at_xpath(path)&.text.to_s.strip.presence }
      id = said.call("videoId").to_s
      return nil unless id.match?(Urls::VIDEO_ID)

      Entry.new(youtube_id: id, title: said.call("title") || id, description: said.call("group/description"),
        published_at: said.call("published")&.then { |time| Time.zone.parse(time)&.to_time },
        views: node.at_xpath("group/community/statistics/@views")&.value&.to_i, short: node.at_xpath("link/@href")&.value.to_s.include?("/shorts/"))
    end
  end
end
