using System.Text.Json;
using System.Xml.Linq;

namespace BaryoDev.Umbraco.AiAssistant.Tests;

/// <summary>The script URLs carry the package version, so browsers fetch the new scripts after an upgrade.</summary>
public class PackageVersionTests
{
    private static string Root()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "BaryoDev.Umbraco.AiAssistant.slnx")))
        {
            dir = dir.Parent;
        }
        return dir?.FullName ?? throw new InvalidOperationException("Repository root not found.");
    }

    private static string Src() => Path.Combine(Root(), "src", "BaryoDev.Umbraco.AiAssistant");

    private static string Plugin() => Path.Combine(Src(), "wwwroot", "App_Plugins", "BaryoDev.AiAssistant");

    [Fact]
    public void Manifest_version_and_script_urls_match_the_package_version()
    {
        var version = XDocument.Load(Path.Combine(Src(), "BaryoDev.Umbraco.AiAssistant.csproj"))
            .Descendants("Version").Single().Value;
        using var manifest = JsonDocument.Parse(File.ReadAllText(Path.Combine(Plugin(), "umbraco-package.json")));

        Assert.Equal(version, manifest.RootElement.GetProperty("version").GetString());
        var urls = manifest.RootElement.GetProperty("extensions").EnumerateArray()
            .SelectMany(ext => new[] { "element", "api" }
                .Where(name => ext.TryGetProperty(name, out _))
                .Select(name => ext.GetProperty(name).GetString()))
            .ToList();
        Assert.NotEmpty(urls);
        Assert.All(urls, url => Assert.EndsWith($".js?v={version}", url));
    }

    [Theory]
    [InlineData("settings-dashboard.js")]
    [InlineData("bulk-dashboard.js")]
    public void Dashboard_loads_the_stylesheet_with_the_script_version_query(string file)
    {
        var script = File.ReadAllText(Path.Combine(Plugin(), file));

        Assert.Contains("const V = new URL(import.meta.url).search;", script);
        Assert.Contains("dashboard.css${V}", script);
    }

    [Fact]
    public void Common_script_carries_no_style_block()
    {
        Assert.DoesNotContain("<style>", File.ReadAllText(Path.Combine(Plugin(), "common.js")));
    }
}
