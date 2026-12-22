# typed: false

require_relative "boot"

require "rails"
# Pick the frameworks you want:
require "active_model/railtie"
require "active_job/railtie"
require "active_record/railtie"
# require "active_storage/engine"
require "action_controller/railtie"
# require "action_mailer/railtie"
# require "action_mailbox/engine"
# require "action_text/engine"
require "action_view/railtie"
# require "action_cable/engine"
# require "rails/test_unit/railtie"

# Require the gems listed in Gemfile, including any gems
# you've limited to :test, :development, or :production.
Bundler.require(*Rails.groups)

require_relative "../lib/middleware/static_cache_control"
require_relative "../lib/middleware/inline_html"

module Stream
  class Application < Rails::Application
    # Initialize configuration defaults for originally generated Rails version.
    config.load_defaults 8.1
    # YJIT where a request waits on Ruby: web. The job runner and the
    # transcoder spend their time waiting on ffmpeg, the share and upstream
    # APIs, and each would keep its own compiled code (up to 128 MB) for
    # little gain, so bin/jobs and bin/transcoder set WITHOUT_YJIT.
    config.yjit = false if ENV["WITHOUT_YJIT"].present?

    # Please, add to the `ignore` list any other `lib` subdirectories that do
    # not contain `.rb` files, or that should not be reloaded or eager loaded.
    # Common ones are `templates`, `generators`, or `middleware`, for example.
    config.autoload_lib(ignore: %w[assets tasks middleware])

    # Configuration for the application, engines, and railties goes here.
    #
    # These settings can be overridden in specific environments using the files
    # in config/environments, which are processed later.
    #
    # The server's zone: what the Grid's schedule, the guide and reminders use
    # unless Settings › General picks another (AppSetting#zone). UTC would
    # bucket evenings into the wrong day, so the default is a real zone;
    # TIME_ZONE overrides it.
    config.time_zone = ENV.fetch("TIME_ZONE", "America/Los_Angeles")

    # Only loads a smaller set of middleware suitable for API only apps.
    # Middleware like session, flash, cookies can be added back manually.
    # Skip views, helpers and assets when generating a new resource.
    config.api_only = true

    # The middleware stack is built before Zeitwerk runs, so this is required
    # by hand (see the require above) and lib/middleware stays out of autoload.
    config.middleware.insert_before ActionDispatch::Static, Middleware::StaticCacheControl
    # Above Rack::Sendfile, below the glass agent's middleware.
    config.middleware.insert_before Rack::Sendfile, Middleware::InlineHtml
  end
end
