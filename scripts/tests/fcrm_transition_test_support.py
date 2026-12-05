"""Prepare a release transition BAT for local, network-mocked tests."""

import hashlib
import os
import pathlib
import re
import subprocess


def prepare_bat(repo, archive, lab, version='3.5.236'):
    archive_sha = hashlib.sha256(archive.read_bytes()).hexdigest()
    supplied = os.environ.get('FCRM_TEST_BAT')
    if supplied:
        bat = pathlib.Path(supplied).resolve()
    else:
        bat = lab / 'transition.bat'
        subprocess.run(
            ['node', str(repo / ('scripts/make-fcrm-transition-' + version + '.mjs')),
             'a' * 40, archive_sha, str(bat)],
            cwd=repo, check=True, stdout=subprocess.DEVNULL,
        )
    data = bat.read_bytes()
    marker = b'# FCRM-POWERSHELL-START'
    if data.count(marker) != 1:
        raise ValueError('Transition BAT must contain exactly one PowerShell marker.')
    body = data.split(marker, 1)[1].lstrip(b'\r\n')
    commits = re.findall(rb"\$PinnedCommit = '([0-9a-f]{40})'", body)
    sums = re.findall(rb"\$ExpectedSha256 = '([0-9a-f]{64})'", body)
    if len(commits) != 1 or len(sums) != 1:
        raise ValueError('Transition BAT does not contain one valid commit pin and SHA-256.')
    if sums[0].decode('ascii') != archive_sha:
        raise ValueError('Transition BAT archive SHA-256 does not match the candidate ZIP.')
    return bat, body, commits[0].decode('ascii'), archive_sha
