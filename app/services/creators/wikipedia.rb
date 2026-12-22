# typed: strict
# frozen_string_literal: true

module Creators
  # Wikipedia's opening paragraph about someone: a creator's bio.
  class Wikipedia
    extend T::Sig
    include UpstreamHttpClient

    class Error < UpstreamHttpClient::Error; end

    sig { override.returns(String) }
    def service_name = "Wikipedia"

    sig { override.returns(T.class_of(UpstreamHttpClient::Error)) }
    def error_class = Error

    sig { override.returns(Integer) }
    def read_timeout = 15

    sig { params(title: String).returns(T.nilable(String)) }
    def summary(title)
      page = ERB::Util.url_encode(title.tr(" ", "_"))
      Wikimedia.ask(self) { parse_object(http_get("https://en.wikipedia.org/api/rest_v1/page/summary/#{page}")) }["extract"].to_s.squish.presence
    end

    sig { params(title: String).returns(String) }
    def self.page_url(title) = "https://en.wikipedia.org/wiki/#{ERB::Util.url_encode(title.tr(" ", "_"))}"
  end
end
