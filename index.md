---
layout: default
title: Romanized and translated lyrics for Spotify, in any script
---
{% capture my_readme %}{% include_relative README.md %}{% endcapture %}
{% comment %}The theme's header already shows the name and tagline: the README's heading and tagline are left out here.{% endcomment %}
{{ my_readme | replace: '# Singable', '' | replace: "**Every song, singable. Lyrics in Spotify's web player in letters you can sing, words you understand, and their own script.**", '' | replace: '> [!NOTE]', '> **Note:**' | replace: '> [!WARNING]', '> **Warning:**' | replace: '> [!IMPORTANT]', '> **Important:**' | replace: '<details>', '' | replace: '</details>', '' | replace: '<summary>Install from a release zip instead (developer mode)</summary>', '#### Install from a release zip instead (developer mode)' | replace: '<div align="center">', '<div align="center" markdown="1">' }}
