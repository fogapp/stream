# typed: strict
# frozen_string_literal: true

# The web, searched through the household's SearXNG (PROPOSAL §5.6). Its
# JSON format has to be on (`search.formats: [html, json]`). What it
# answers is somebody else's text: shown and matched against, never obeyed.
class WebSearch
  extend T::Sig
  include UpstreamHttpClient

  class Error < UpstreamHttpClient::Error; end

  class Found < T::Struct
    extend T::Sig

    const :title, String
    const :url, String
    const :snippet, String

    sig { returns(String) }
    def host = URI.parse(url).host.to_s.downcase.delete_prefix("www.")
  end

  MOST = 20

  # The household's, when it has one and it's on.
  sig { params(household: Household).returns(T.nilable(WebSearch)) }
  def self.for(household)
    setting = WebSearchSetting.unscoped.find_by(household_id: household.id, enabled: true)
    setting && new(setting)
  end

  sig { params(setting: WebSearchSetting).void }
  def initialize(setting)
    @setting = setting
  end

  sig { override.returns(String) }
  def service_name = "Web search"

  sig { override.returns(T.class_of(UpstreamHttpClient::Error)) }
  def error_class = Error

  # The household's own SearXNG, at the address an admin typed into Settings.
  sig { override.returns(T::Boolean) }
  def allow_private_addresses? = true # rubocop:disable Stream/NoUnreviewedPrivateEgress

  sig { params(query: String).returns(T::Array[Found]) }
  def search(query)
    body = parse_object(http_get(with_query("#{@setting.url}/search", { q: query, format: "json" })), strict: true)
    Array(body["results"]).grep(Hash).filter_map do |row|
      url = row["url"].to_s
      next unless valid?(url)

      Found.new(title: row["title"].to_s.squish.truncate(200), url: url, snippet: row["content"].to_s.squish.truncate(400))
    end.first(MOST)
  rescue UpstreamHttpClient::AuthError
    raise Error, "SearXNG refused: turn on its JSON format (search.formats in its settings)"
  end

  sig { returns([ T::Boolean, String ]) }
  def test_connection
    answer_test do
      count = search("youtube").size
      count.zero? ? "SearXNG answered, but found nothing: check its search engines" : "SearXNG answered"
    end
  end

  private

  sig { params(url: String).returns(T::Boolean) }
  def valid?(url)
    uri = URI.parse(url)
    %w[http https].include?(uri.scheme) && uri.host.present?
  rescue URI::InvalidURIError
    false
  end
end
