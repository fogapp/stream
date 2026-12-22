# typed: false
# frozen_string_literal: true

# Wikidata, YouTube and SearXNG as they answered for a creator, cut down.
module CreatorHelpers
  NL = "UC3tNpTOHsTnkmbwztCs30sA"
  WIKIDATA = "https://www.wikidata.org/w/api.php"

  def claim(value, qualifiers: {}, rank: "normal")
    { "rank" => rank, "mainsnak" => { "datavalue" => { "value" => value } },
      "qualifiers" => qualifiers.transform_values { |said| [ { "datavalue" => { "value" => said } } ] } }
  end

  def northernlion_entity
    ref = ->(id) { claim({ "id" => id }) }
    { "id" => "Q110665353", "labels" => { "en" => { "value" => "Northernlion" } },
      "descriptions" => { "en" => { "value" => "Canadian YouTuber" } }, "aliases" => { "en" => [ { "value" => "NL" } ] },
      "sitelinks" => { "enwiki" => { "title" => "Northernlion" } },
      "claims" => {
        "P2397" => [ claim(NL, qualifiers: { "P1810" => "Northernlion", "P11245" => "Northernlion" }), claim("UCold0000000000000000000", qualifiers: { "P582" => "ended" }) ],
        "P5797" => [ claim("northernlion"), claim("struckout", rank: "deprecated") ], "P735" => [ ref.call("Q1") ], "P734" => [ ref.call("Q2") ],
        "P27" => [ ref.call("Q16") ], "P569" => [ claim({ "time" => "+1988-11-28T00:00:00Z", "precision" => 11 }) ],
        "P6262" => [ claim("youtube:Northernlion"), claim("northernlion:Northernlion") ]
      } }
  end

  def stub_wikidata(namesakes: {})
    allow_any_instance_of(Creators::Wikidata).to receive(:sleep) # rubocop:disable RSpec/AnyInstance
    allow_any_instance_of(Creators::Identifier).to receive(:sleep) # rubocop:disable RSpec/AnyInstance
    names = { "Q1" => "Ryan", "Q2" => "Letourneau", "Q16" => "Canada" }.transform_values { |name| { "labels" => { "en" => { "value" => name } } } }
    stub_request(:get, WIKIDATA).with(query: hash_including({})).to_return do |request|
      asked = request.uri.query_values
      body =
        case asked["action"]
        when "query" then { query: { search: asked["srsearch"].include?(NL) ? [ { title: "Q110665353" } ] : [] } }
        when "wbsearchentities"
          name = asked["search"]
          { search: Array.new(namesakes.fetch(name, 1)) { |n| { id: "Q#{900 + n}", label: name } } }
        when "wbgetentities"
          ids = asked["ids"].split("|")
          { entities: { "Q110665353" => northernlion_entity, **names.to_h { |id, row| [ id, { "id" => id, **row } ] } }.slice(*ids) }
        end
      { status: 200, body: body.to_json, headers: { "Content-Type" => "application/json" } }
    end
    stub_request(:get, "https://en.wikipedia.org/api/rest_v1/page/summary/Northernlion")
      .to_return(status: 200, body: { extract: "Ryan Letourneau is a Canadian streamer." }.to_json)
  end

  def channel_listing(id = NL, title: "Northernlion", handle: "@Northernlion")
    { "_type" => "playlist", "channel" => title, "channel_id" => id, "uploader_id" => handle, "description" => "Daily videos.",
      "thumbnails" => [ { "id" => "avatar_uncropped", "url" => "https://yt3.ggpht.com/av" }, { "id" => "banner_uncropped", "url" => "https://yt3.googleusercontent.com/ban" } ],
      "entries" => [] }
  end
end

RSpec.configure { |config| config.include CreatorHelpers }

# A YouTube of a few channels, for discovery to look around.
module FakeYoutube
  FAN = "UC_O58Rr2DOskJvs9bArpLkQ"
  HOST = "UCkXqT1sYcVd0Nz5oW2mHb8A"
  STRANGER = "UCaaaaaaaaaaaaaaaaaaaaaa"

  def feed_xml(title, *videos)
    entries = videos.map do |id, name, description, at, short|
      "<entry><yt:videoId>#{id}</yt:videoId><title>#{ERB::Util.html_escape(name)}</title><link rel=\"alternate\" href=\"https://www.youtube.com/#{short ? "shorts/" : "watch?v="}#{id}\"/>" \
        "<published>#{(at || 1.day.ago).iso8601}</published><media:group><media:description>#{ERB::Util.html_escape(description)}</media:description>" \
        "<media:community><media:statistics views=\"12\"/></media:community></media:group></entry>"
    end
    %(<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom"><title>#{title}</title>#{entries.join}</feed>)
  end

  def stub_feed(channel_id, title, *videos)
    stub_request(:get, "https://www.youtube.com/feeds/videos.xml?channel_id=#{channel_id}").to_return(status: 200, body: feed_xml(title, *videos))
  end

  def found_video(id, title, channel_id, channel, seconds: 600, description: nil)
    { "id" => id, "title" => title, "channel_id" => channel_id, "channel" => channel, "duration" => seconds, "view_count" => 100, "description" => description,
      "timestamp" => 3.days.ago.to_i }
  end

  # `searched` answers every video search; `tabs` is { channel id => [entries] }.
  def stub_youtube(searched: [], channels: [], tabs: {})
    allow_any_instance_of(Creators::Discovery).to receive(:sleep) # rubocop:disable RSpec/AnyInstance
    allow(Youtube::YtDlp).to receive(:json) do |url, *|
      if url.include?("/results?") then { "entries" => url.include?("EgIQAg") ? channels : searched }
      elsif (id = url[%r{channel/([^/]+)/videos}, 1]) then { "_type" => "playlist", "channel_id" => id, "channel" => nil, "entries" => tabs.fetch(id, []) }
      else { "entries" => [] }
      end
    end
  end
end

RSpec.configure { |config| config.include FakeYoutube }
