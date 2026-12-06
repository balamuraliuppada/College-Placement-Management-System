db.getSiblingDB('college_placement_db').createUser({
  user: 'placement',
  pwd: process.env.MONGO_APP_PASSWORD,
  roles: [{ role: 'readWrite', db: 'college_placement_db' }],
});
