import { runAll, summarize } from "../domain/suite";

async function main() {
  const { results } = await runAll();
  console.log(summarize(results));
  if (results.some((result) => !result.pass)) process.exit(1);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Eval runner failed";
  console.error(message);
  process.exit(1);
});
