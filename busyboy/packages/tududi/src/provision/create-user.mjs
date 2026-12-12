// Reads the account from the environment and creates it the way
// backend/scripts/user-create.js does. The password is not a CLI argument,
// so it does not show up in `ps`.
import * as NodeModule from "node:module";
import * as NodePath from "node:path";

const backend = NodeModule.createRequire(NodePath.join(process.cwd(), "package.json"));

try {
  backend("dotenv").config();
} catch {
  // tududi loads dotenv the same way and continues when it is absent.
}

const { createOrUpdateUser, validateEmail, validatePassword, MIN_LENGTH_POLICY_MESSAGE } = backend(
  "./modules/users/userService",
);
const { Role, User } = backend("./models");

const email = process.env.BUSYBOY_TUDUDI_USER_EMAIL;
const password = process.env.BUSYBOY_TUDUDI_USER_PASSWORD;
const isAdminArg = process.env.BUSYBOY_TUDUDI_USER_ADMIN;

if (!email || password === undefined) {
  console.error("BUSYBOY_TUDUDI_USER_EMAIL and BUSYBOY_TUDUDI_USER_PASSWORD are required.");
  process.exit(1);
}

if (!validateEmail(email)) {
  console.error("Invalid email format");
  process.exit(1);
}

try {
  const existingUser = await User.findOne({ where: { email } });
  if (!existingUser && !validatePassword(password)) {
    console.error(MIN_LENGTH_POLICY_MESSAGE);
    process.exit(1);
  }

  console.log(`Creating user with email: ${email}`);

  const { user, created, passwordUpdated } = await createOrUpdateUser(email, password, {
    updatePassword: false,
  });

  const shouldBeAdmin = String(isAdminArg).toLowerCase() === "true";
  if (shouldBeAdmin) {
    const [role, roleCreated] = await Role.findOrCreate({
      where: { user_id: user.id },
      defaults: { user_id: user.id, is_admin: true },
    });
    if (!roleCreated && !role.is_admin) {
      role.is_admin = true;
      await role.save();
    }
  }

  if (created) {
    console.log("User created successfully");
  } else if (passwordUpdated) {
    console.log("User exists, password updated");
  } else {
    console.log("User exists, password left unchanged");
  }

  console.log(`Email: ${user.email}`);
  console.log(`User ID: ${user.id}`);
  console.log(`Created: ${user.created_at}`);
  if (isAdminArg !== undefined) {
    console.log(`Admin: ${shouldBeAdmin ? "yes" : "no"}`);
  }

  process.exit(0);
} catch {
  console.error("tududi user creation failed.");
  process.exit(1);
}
