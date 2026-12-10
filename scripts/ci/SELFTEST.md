# CI failure-propagation self-test branch

This branch exists only to run .github/workflows/ci-failure-propagation-selftest.yml with its deliberate-failure jobs.
A FAILED run on this branch is the expected result: it proves a failed required step fails the workflow.
